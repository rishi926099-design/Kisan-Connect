const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");

const User = require("../models/auth/user.model");
const Session = require("../models/auth/session.model");

const ApiError = require("../utils/ApiError");
const asyncHandler = require("../utils/asyncHandler");

/* ==========================================
   Verify JWT Access Token
========================================== */

const verifyJWT = asyncHandler(async (req, res, next) => {

    /* ======================================
       Extract Access Token
    ====================================== */

    const authorization = req.headers.authorization;

    const match = typeof authorization === "string"
        ? authorization.match(/^Bearer\s+(\S+)$/i)
        : null;

    if (!match) {
        throw new ApiError(
            401,
            "Access token is required"
        );
    }

    const accessToken = match[1];

    /* ======================================
       Verify Token Configuration
    ====================================== */

    if (!process.env.ACCESS_TOKEN_SECRET) {
        throw new ApiError(
            500,
            "Authentication configuration missing"
        );
    }

    /* ======================================
       Verify Token Signature
    ====================================== */

    let decoded;

    try {

        decoded = jwt.verify(
            accessToken,
            process.env.ACCESS_TOKEN_SECRET,
            {
                algorithms: ["HS256"],
                issuer: "kisan-connect"
            }
        );

    } catch (error) {

        if (error.name === "TokenExpiredError") {
            throw new ApiError(
                401,
                "Access token has expired"
            );
        }

        throw new ApiError(
            401,
            "Invalid access token"
        );
    }

    /* ======================================
       Validate Token Payload
    ====================================== */

    if (
        !decoded ||
        decoded.type !== "access" ||
        !mongoose.isObjectIdOrHexString(decoded.sub) ||
        typeof decoded.sid !== "string" ||
        !decoded.sid ||
        !Number.isFinite(decoded.iat) ||
        !Number.isFinite(decoded.exp)
    ) {
        throw new ApiError(
            401,
            "Invalid token payload"
        );
    }

    /* ======================================
       Find Authenticated User
    ====================================== */

    const user = await User.findById(
        decoded.sub
    ).select("-password");

    if (!user || user.deletedAt) {
        throw new ApiError(
            401,
            "User account not found"
        );
    }

    if (!user.isActive) {
        throw new ApiError(
            403,
            "Your account is inactive"
        );
    }

    if (user.isBlocked) {
        throw new ApiError(
            403,
            "Your account has been blocked"
        );
    }

    /* ======================================
       Verify Active Session
    ====================================== */

    const session = await Session.findOne({
        sessionId: decoded.sid,
        user: user._id,
        isRevoked: false,
        expiresAt: {
            $gt: new Date()
        }
    }).select(
        "sessionId user createdAt expiresAt"
    );

    if (!session) {
        throw new ApiError(
            401,
            "Session expired or revoked. Please login again"
        );
    }

    /* ======================================
       Check Password Change
    ====================================== */

    if (
        user.passwordChangedAt &&
        session.createdAt <= user.passwordChangedAt
    ) {
        throw new ApiError(
            401,
            "Password has changed. Please login again"
        );
    }

    /* ======================================
       Attach Authentication Context
    ====================================== */

    req.user = user;

    req.session = session;

    req.auth = {
        userId: user._id.toString(),
        role: user.role,
        sessionId: session.sessionId,
        tokenId: decoded.jti,
        issuedAt: decoded.iat,
        expiresAt: decoded.exp
    };

    next();
});

/* ==========================================
   Exports
========================================== */

module.exports = {
    verifyJWT
};