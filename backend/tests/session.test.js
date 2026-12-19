require("dotenv").config();

const mongoose = require("mongoose");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

const connectDB = require("../config/db");
const AuthService = require("../services/auth/auth.service");
const User = require("../models/auth/user.model");
const Session = require("../models/auth/session.model");
const { verifyJWT } = require("../middleware/auth.middleware");

/* ==========================================
   Test JWT Middleware
========================================== */

const authenticate = (token) => {

    return new Promise((resolve, reject) => {

        const req = {
            headers: {
                authorization: `Bearer ${token}`
            }
        };

        verifyJWT(req, {}, (error) => {

            if (error) {
                return reject(error);
            }

            resolve(req);
        });
    });
};

/* ==========================================
   Refresh Token and Logout Testing
========================================== */

const testSession = async () => {

    let createdUserId;

    try {

        console.log("Starting Session Tests...");

        await connectDB();
        await User.init();
        await Session.init();

        const testUser = {
            fullName: "Test Session Farmer",
            email: `test.session.${crypto.randomUUID()}@example.com`,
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

        const credentials = {
            email: testUser.email,
            password: testUser.password
        };

        const login = await AuthService.loginUser(credentials);

        console.log("PASS: User Login");

        /* ==================================
           Verify Active Access Token
        ================================== */

        const request = await authenticate(
            login.accessToken
        );

        assert.equal(
            request.auth.userId,
            String(createdUserId)
        );

        console.log("PASS: Active Access Token Accepted");

        /* ==================================
           Refresh Token Rotation
        ================================== */

        const refreshed =
            await AuthService.refreshAccessToken(
                login.refreshToken
            );

        assert.ok(refreshed.accessToken);
        assert.ok(refreshed.refreshToken);

        assert.notEqual(
            refreshed.refreshToken,
            login.refreshToken
        );

        assert.equal(
            refreshed.sessionId,
            login.sessionId
        );

        console.log("PASS: Refresh Token Rotation");

        await authenticate(refreshed.accessToken);

        console.log("PASS: New Access Token Accepted");

        /* ==================================
           Old Refresh Token Reuse
        ================================== */

        await assert.rejects(
            () => AuthService.refreshAccessToken(
                login.refreshToken
            ),
            error => error.statusCode === 401
        );

        console.log("PASS: Old Refresh Token Rejected");

        const reusedSession = await Session.findOne({
            sessionId: login.sessionId
        });

        assert.equal(reusedSession.isRevoked, true);
        assert.equal(
            reusedSession.revokeReason,
            "token_reuse"
        );

        console.log("PASS: Token Reuse Detected");
        console.log("PASS: Compromised Session Revoked");

        await assert.rejects(
            () => authenticate(refreshed.accessToken),
            error => error.statusCode === 401
        );

        console.log("PASS: Revoked Access Token Rejected");

        /* ==================================
           Logout Testing
        ================================== */

        const newLogin = await AuthService.loginUser(
            credentials
        );

        await AuthService.logoutUser(
            createdUserId,
            newLogin.sessionId
        );

        const loggedOutSession = await Session.findOne({
            sessionId: newLogin.sessionId
        });

        assert.equal(loggedOutSession.isRevoked, true);
        assert.equal(
            loggedOutSession.revokeReason,
            "logout"
        );

        console.log("PASS: User Logout");

        await assert.rejects(
            () => authenticate(newLogin.accessToken),
            error => error.statusCode === 401
        );

        console.log("PASS: Logged Out Access Token Rejected");

        await assert.rejects(
            () => AuthService.refreshAccessToken(
                newLogin.refreshToken
            ),
            error => error.statusCode === 401
        );

        console.log("PASS: Logged Out Refresh Token Rejected");

        console.log("All Session Tests Passed!");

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

testSession();
