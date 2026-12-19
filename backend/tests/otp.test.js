require("dotenv").config();

const mongoose = require("mongoose");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

const connectDB = require("../config/db");

const AuthService = require("../services/auth/auth.service");
const OTPService = require("../services/auth/otp.service");

const User = require("../models/auth/user.model");
const OTP = require("../models/auth/otp.model");

const { verifyOTP } = require("../utils/generateOTP");

/* ==========================================
   OTP and Email Verification Testing
========================================== */

const testOTP = async () => {

    let createdUserId;

    try {

        console.log("Starting OTP Tests...");

        await connectDB();
        await User.init();
        await OTP.init();

        /* ==================================
           Create Temporary User
        ================================== */

        const testUser = {
            fullName: "Test OTP Farmer",
            email: `test.otp.${crypto.randomUUID()}@example.com`,
            phone: String(
                crypto.randomInt(6000000000, 10000000000)
            ),
            password: "Test@123456",
            role: "farmer"
        };

        const registered = await AuthService.registerUser(
            testUser
        );

        createdUserId = registered._id;

        console.log("PASS: Test User Created");

        /* ==================================
           Generate OTP
        ================================== */

        const result = await OTPService.createOTP(
            testUser.email,
            "email_verification"
        );

        assert.ok(result);
        assert.match(result.otp, /^\d{6}$/);

        console.log("PASS: Six Digit OTP Generated");

        /* ==================================
           Verify OTP Database Storage
        ================================== */

        const otpRecord = await OTP.findOne({
            user: createdUserId,
            purpose: "email_verification"
        }).select("+otpHash");

        assert.ok(otpRecord);
        assert.equal(otpRecord.isUsed, false);
        assert.equal(otpRecord.attempts, 0);

        console.log("PASS: OTP Stored in MongoDB");

        /* ==================================
           Verify OTP Hashing
        ================================== */

        assert.notEqual(
            otpRecord.otpHash,
            result.otp
        );

        assert.equal(
            verifyOTP(result.otp, otpRecord.otpHash),
            true
        );

        console.log("PASS: OTP Hashing");

        /* ==================================
           Verify OTP Expiration
        ================================== */

        assert.ok(
            otpRecord.expiresAt > new Date()
        );

        console.log("PASS: OTP Expiration Configured");

        /* ==================================
           Resend Cooldown
        ================================== */

        await assert.rejects(
            () => OTPService.createOTP(
                testUser.email,
                "email_verification"
            ),
            error => error.statusCode === 429
        );

        console.log("PASS: OTP Resend Cooldown");

        /* ==================================
           Invalid OTP Testing
        ================================== */

        const wrongOTP =
            result.otp === "000000"
                ? "111111"
                : "000000";

        await assert.rejects(
            () => OTPService.consumeOTP(
                testUser.email,
                "email_verification",
                wrongOTP
            )
        );

        const failedAttempt = await OTP.findById(
            otpRecord._id
        );

        assert.equal(failedAttempt.attempts, 1);
        assert.equal(failedAttempt.isUsed, false);

        console.log("PASS: Invalid OTP Rejected");
        console.log("PASS: Failed Attempt Recorded");

        /* ==================================
           Verify Email
        ================================== */

        const verification = await AuthService.verifyEmail({
            email: testUser.email,
            otp: result.otp
        });

        assert.equal(
            verification.user.isEmailVerified,
            true
        );

        const verifiedUser = await User.findById(
            createdUserId
        );

        assert.equal(
            verifiedUser.isEmailVerified,
            true
        );

        console.log("PASS: Email Verification");

        /* ==================================
           Verify OTP Consumption
        ================================== */

        const consumedOTP = await OTP.findById(
            otpRecord._id
        );

        assert.equal(consumedOTP.isUsed, true);
        assert.ok(consumedOTP.usedAt);

        console.log("PASS: OTP Marked as Used");

        /* ==================================
           Prevent OTP Reuse
        ================================== */

        await assert.rejects(
            () => OTPService.consumeOTP(
                testUser.email,
                "email_verification",
                result.otp
            )
        );

        console.log("PASS: OTP Reuse Prevented");

        console.log("All OTP Tests Passed!");

    } catch (error) {

        console.error("TEST FAILED:", error.message);
        process.exitCode = 1;

    } finally {

        try {

            if (createdUserId) {

                await OTP.deleteMany({
                    user: createdUserId
                });

                await User.deleteOne({
                    _id: createdUserId
                });

                console.log("Test User and OTP Removed");
            }

        } catch (error) {

            console.error("Cleanup Failed:", error.message);
            process.exitCode = 1;

        } finally {

            await mongoose.disconnect();
        }
    }
};

testOTP();
