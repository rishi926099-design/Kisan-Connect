require("dotenv").config();

const mongoose = require("mongoose");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

const connectDB = require("../config/db");
const AuthService = require("../services/auth/auth.service");
const User = require("../models/auth/user.model");

const testRegistration = async () => {

    let createdUserId;

    try {

        console.log("Starting Registration Test...");

        await connectDB();
        await User.init();

        const testUser = {
            fullName: "Test Farmer",
            email: `test.farmer.${Date.now()}@example.com`,
            phone: String(
                crypto.randomInt(6000000000, 10000000000)
            ),
            password: "Test@123456",
            role: "farmer"
        };

        const result = await AuthService.registerUser(testUser);

        createdUserId = result._id;

        assert.ok(createdUserId);

        console.log("PASS: User Registration");

        const user = await User.findById(
            createdUserId
        ).select("+password");

        assert.ok(user);
        assert.equal(user.role, "farmer");

        console.log("PASS: User Stored in MongoDB");

        assert.notEqual(user.password, testUser.password);

        assert.equal(
            await user.comparePassword(testUser.password),
            true
        );

        console.log("PASS: Password Hashing");

        assert.equal(result.password, undefined);

        console.log("PASS: Password Privacy");

        await assert.rejects(
            () => AuthService.registerUser(testUser),
            error => error.statusCode === 409
        );

        console.log("PASS: Duplicate Registration Blocked");

        console.log("All Registration Tests Passed!");

    } catch (error) {

        console.error("TEST FAILED:", error.message);
        process.exitCode = 1;

    } finally {

        try {

            if (createdUserId) {

                await User.deleteOne({
                    _id: createdUserId
                });

                console.log("Test User Removed");
            }

        } catch (error) {

            console.error("Cleanup Failed:", error.message);
            process.exitCode = 1;

        } finally {

            await mongoose.disconnect();
        }
    }
};

testRegistration();
