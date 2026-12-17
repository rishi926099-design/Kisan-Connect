const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");

const User = require("../models/auth/user.model");
const ApiError = require("../utils/ApiError");
const asyncHandler = require("../utils/asyncHandler");


const verifyJWT = asyncHandler(async (req, res, next) => {

    const authorization = req.headers.authorization;

    const token = authorization
        ?.match(/^Bearer\s+(\S+)$/i)?.[1];

    if (!token) {
        throw new ApiError(401, "Access token is required");
    }

    if (!process.env.ACCESS_TOKEN_SECRET) {
        throw new ApiError(500, "Authentication configuration error");
    }

    let decoded;

    try {

        decoded = jwt.verify(
            token,
            process.env.ACCESS_TOKEN_SECRET,
            {
                algorithms: ["HS256"],
                issuer: "kisan-connect"
            }
        );

    } catch (error) {

        if (error.name === "TokenExpiredError") {
            throw new ApiError(401, "Access token expired");
        }

        throw new ApiError(401, "Invalid access token");
    }


    if (
        decoded.type !== "access" ||
        !mongoose.isObjectIdOrHexString(decoded.sub) ||
        !Number.isFinite(decoded.iat) ||
        !Number.isFinite(decoded.exp)
    ) {
        throw new ApiError(401, "Invalid access token");
    }


    const user = await User.findById(decoded.sub)
        .select("-password");

    if (!user || user.deletedAt) {
        throw new ApiError(401, "User account not found");
    }

    if (!user.isActive) {
        throw new ApiError(403, "User account is inactive");
    }

    if (user.isBlocked) {
        throw new ApiError(403, "User account is blocked");
    }


    if (
        user.passwordChangedAt &&
        decoded.iat <= Math.floor(
            user.passwordChangedAt.getTime() / 1000
        )
    ) {
        throw new ApiError(
            401,
            "Password changed. Please login again"
        );
    }


    req.user = user;

    next();
});


module.exports = {
    verifyJWT
};