require("dotenv").config();

const mongoose = require("mongoose");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const jwt = require("jsonwebtoken");

const connectDB = require("../config/db");
const AuthService = require("../services/auth/auth.service");
const User = require("../models/auth/user.model");
const Session = require("../models/auth/session.model");

const testLogin = async () => {

    let createdUserId;

    try {

        console.log("Starting Login Test...");

        await connectDB();
        await User.init();
        await Session.init();

        const testUser = {
            fullName: "Test Login Farmer",
            email: `test.login.${crypto.randomUUID()}@example.com`,
            phone: String(
                crypto.randomInt(6000000000, 10000000000)
            ),
            password: "Test@123456",
            role: "farmer"
        };

        /* ==================================
           Create Test User
        ================================== */

        const registered = await AuthService.registerUser(
            testUser
        );

        createdUserId = registered._id;

        console.log("PASS: Test User Created");

        /* ==================================
           Login User
        ================================== */

        const result = await AuthService.loginUser(
            {
                email: testUser.email,
                password: testUser.password
            },
            {
                deviceName: "Test Device",
                userAgent: "Kisan Connect Test",
                ipAddress: "127.0.0.1"
            }
        );

        assert.ok(result.user);
        assert.ok(result.accessToken);
        assert.ok(result.refreshToken);
        assert.ok(result.sessionId);

        console.log("PASS: User Login");

        /* ==================================
           Verify Access Token
        ================================== */

        const access = jwt.verify(
            result.accessToken,
            process.env.ACCESS_TOKEN_SECRET,
            {
                algorithms: ["HS256"],
                issuer: "kisan-connect"
            }
        );

        assert.equal(access.type, "access");
        assert.equal(access.role, "farmer");
        assert.equal(access.sub, String(createdUserId));
        assert.equal(access.sid, result.sessionId);

        console.log("PASS: Access Token Verification");

        /* ==================================
           Verify Refresh Token
        ================================== */

        const refresh = jwt.verify(
            result.refreshToken,
            process.env.REFRESH_TOKEN_SECRET,
            {
                algorithms: ["HS256"],
                issuer: "kisan-connect"
            }
        );

        assert.equal(refresh.type, "refresh");
        assert.equal(refresh.sub, String(createdUserId));
        assert.equal(refresh.sid, result.sessionId);

        console.log("PASS: Refresh Token Verification");

        /* ==================================
           Verify Session Storage
        ================================== */

        const session = await Session.findOne({
            sessionId: result.sessionId,
            user: createdUserId
        }).select("+refreshTokenHash");

        assert.ok(session);
        assert.equal(session.isRevoked, false);

        const expectedHash = crypto
            .createHash("sha256")
            .update(result.refreshToken)
            .digest("hex");

        assert.equal(
            session.refreshTokenHash,
            expectedHash
        );

        console.log("PASS: Session Stored in MongoDB");
        console.log("PASS: Refresh Token Hashing");

        /* ==================================
           Verify Password Privacy
        ================================== */

        assert.equal(result.user.password, undefined);

        console.log("PASS: Password Privacy");

        /* ==================================
           Invalid Password Test
        ================================== */

        await assert.rejects(
            () => AuthService.loginUser({
                email: testUser.email,
                password: "WrongPassword123"
            }),
            error => error.statusCode === 401
        );

        console.log("PASS: Invalid Password Rejected");

        console.log("All Login Tests Passed!");

    } catch (error) {

        console.error("TEST FAILED:", error.message);
        process.exitCode = 1;

    } finally {

        try {

            if (createdUserId) {

                await Session.deleteMany({
                    user: createdUserId
                });

                await User.deleteOne({
                    _id: createdUserId
                });

                console.log("Test User and Sessions Removed");
            }

        } catch (error) {

            console.error("Cleanup Failed:", error.message);
            process.exitCode = 1;

        } finally {

            await mongoose.disconnect();
        }
    }
};

testLogin();
