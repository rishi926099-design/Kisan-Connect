require("dotenv").config();

const mongoose = require("mongoose");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

const connectDB = require("../config/db");

const AuthService = require("../services/auth/auth.service");
const OTPService = require("../services/auth/otp.service");
const EmailService = require("../services/notifications/email.service");

const User = require("../models/auth/user.model");
const OTP = require("../models/auth/otp.model");
const Session = require("../models/auth/session.model");

const { verifyJWT } = require("../middleware/auth.middleware");

/* ==========================================
   Authentication Helper
========================================== */

const authenticate = (token) => {

    return new Promise((resolve, reject) => {

        const req = {
            headers: {
                authorization: `Bearer ${token}`
            }
        };

        verifyJWT(req, {}, (error) => {

            if (error) return reject(error);

            resolve(req);
        });
    });
};

/* ==========================================
   Password Testing
========================================== */

const testPassword = async () => {

    let createdUserId;
    let capturedOTP;

    const originalSendOTP = EmailService.sendOTPEmail;

    const originalNotification =
        EmailService.sendPasswordChangedEmail;

    try {

        console.log("Starting Password Tests...");

        await connectDB();

        await User.init();
        await OTP.init();
        await Session.init();

        /* ==================================
           Create Temporary User
        ================================== */

        const testUser = {
            fullName: "Test Password Farmer",
            email: `test.password.${crypto.randomUUID()}@example.com`,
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

        const login = await AuthService.loginUser({
            email: testUser.email,
            password: testUser.password
        });

        console.log("PASS: Initial Login");

        /* ==================================
           Mock Email Delivery
        ================================== */

        EmailService.sendOTPEmail = async (
            email,
            otp,
            purpose
        ) => {

            assert.equal(email, testUser.email);
            assert.equal(purpose, "password_reset");

            capturedOTP = otp;

            return { success: true };
        };

        EmailService.sendPasswordChangedEmail =
            async () => ({ success: true });

        /* ==================================
           Forgot Password
        ================================== */

        const forgot = await AuthService.forgotPassword({
            email: testUser.email
        });

        assert.ok(forgot.message);
        assert.match(capturedOTP, /^\d{6}$/);
        assert.equal(forgot.otp, undefined);

        console.log("PASS: Forgot Password");
        console.log("PASS: Password Reset OTP Generated");
        console.log("PASS: OTP Not Exposed in Response");

        /* ==================================
           Reset Password
        ================================== */

        const resetPassword = "Reset@123456";

        const reset = await AuthService.resetPassword({
            email: testUser.email,
            otp: capturedOTP,
            newPassword: resetPassword,
            confirmPassword: resetPassword
        });

        assert.equal(reset.loginRequired, true);

        console.log("PASS: Password Reset");

        /* ==================================
           Verify Old Password Rejected
        ================================== */

        await assert.rejects(
            () => AuthService.loginUser({
                email: testUser.email,
                password: testUser.password
            }),
            error => error.statusCode === 401
        );

        console.log("PASS: Old Password Rejected");

        /* ==================================
           Verify Old Sessions Revoked
        ================================== */

        const oldSession = await Session.findOne({
            sessionId: login.sessionId
        });

        assert.equal(oldSession.isRevoked, true);

        await assert.rejects(
            () => authenticate(login.accessToken),
            error => error.statusCode === 401
        );

        console.log("PASS: Old Sessions Revoked");

        /* ==================================
           Login with Reset Password
        ================================== */

        const newLogin = await AuthService.loginUser({
            email: testUser.email,
            password: resetPassword
        });

        assert.ok(newLogin.accessToken);

        console.log("PASS: Login with Reset Password");

        /* ==================================
           Change Password
        ================================== */

        const changedPassword = "Changed@123456";

        await AuthService.changePassword(
            createdUserId,
            {
                currentPassword: resetPassword,
                newPassword: changedPassword,
                confirmPassword: changedPassword
            }
        );

        console.log("PASS: Change Password");

        /* ==================================
           Verify Session Revocation
        ================================== */

        await assert.rejects(
            () => authenticate(newLogin.accessToken),
            error => error.statusCode === 401
        );

        console.log("PASS: Change Password Session Revocation");

        /* ==================================
           Final Password Verification
        ================================== */

        const user = await User.findById(
            createdUserId
        ).select("+password");

        assert.notEqual(user.password, changedPassword);

        assert.equal(
            await user.comparePassword(changedPassword),
            true
        );

        assert.equal(
            await user.comparePassword(resetPassword),
            false
        );

        console.log("PASS: New Password Hashing");

        const finalLogin = await AuthService.loginUser({
            email: testUser.email,
            password: changedPassword
        });

        assert.ok(finalLogin.accessToken);

        console.log("PASS: Final Login");

        console.log("All Password Tests Passed!");

    } catch (error) {

        console.error("TEST FAILED:", error.message);
        process.exitCode = 1;

    } finally {

        EmailService.sendOTPEmail = originalSendOTP;

        EmailService.sendPasswordChangedEmail =
            originalNotification;

        try {

            if (createdUserId) {

                await OTP.deleteMany({
                    user: createdUserId
                });

                await Session.deleteMany({
                    user: createdUserId
                });

                await User.deleteOne({
                    _id: createdUserId
                });

                console.log("Test Data Removed");
            }

        } catch (error) {

            console.error("Cleanup Failed:", error.message);
            process.exitCode = 1;

        } finally {

            await mongoose.disconnect();
        }
    }
};

testPassword();
