const jwt = require("jsonwebtoken");
const crypto = require("crypto");

const User = require("../../models/auth/user.model");
const Session = require("../../models/auth/session.model");

const ApiError = require("../../utils/ApiError");

/* ==========================================
   Token Configuration
========================================== */

const TOKEN_ISSUER = "kisan-connect";

const getSecret = (type) => {

    const secret = type === "access"
        ? process.env.ACCESS_TOKEN_SECRET
        : process.env.REFRESH_TOKEN_SECRET;

    if (!secret) {
        throw new ApiError(
            500,
            "Token configuration is missing"
        );
    }

    return secret;
};

/* ==========================================
   Hash Refresh Token
========================================== */

const hashToken = (token) => {

    return crypto
        .createHash("sha256")
        .update(token)
        .digest("hex");
};

/* ==========================================
   Check Account Status
========================================== */

const checkAccountStatus = (user) => {

    if (
        !user ||
        user.deletedAt ||
        !user.isActive ||
        user.isBlocked
    ) {
        throw new ApiError(
            401,
            "Account is unavailable"
        );
    }
};

/* ==========================================
   Generate Access Token
========================================== */

const generateAccessToken = (user, sessionId) => {

    return jwt.sign(
        {
            sub: user._id.toString(),
            role: user.role,
            type: "access",
            sid: sessionId
        },
        getSecret("access"),
        {
            algorithm: "HS256",
            expiresIn:
                process.env.ACCESS_TOKEN_EXPIRY || "15m",
            issuer: TOKEN_ISSUER,
            jwtid: crypto.randomUUID()
        }
    );
};

/* ==========================================
   Generate Refresh Token
========================================== */

const generateRefreshToken = (
    user,
    sessionId,
    tokenVersion
) => {

    return jwt.sign(
        {
            sub: user._id.toString(),
            type: "refresh",
            sid: sessionId,
            version: tokenVersion
        },
        getSecret("refresh"),
        {
            algorithm: "HS256",
            expiresIn:
                process.env.REFRESH_TOKEN_EXPIRY || "7d",
            issuer: TOKEN_ISSUER,
            jwtid: crypto.randomUUID()
        }
    );
};

/* ==========================================
   Verify Refresh Token
========================================== */

const verifyRefreshToken = (token) => {

    const secret = getSecret("refresh");

    let decoded;

    try {

        decoded = jwt.verify(token, secret, {
            algorithms: ["HS256"],
            issuer: TOKEN_ISSUER
        });

    } catch (error) {

        throw new ApiError(
            401,
            "Invalid or expired refresh token"
        );
    }

    if (
        !decoded ||
        decoded.type !== "refresh" ||
        typeof decoded.sid !== "string" ||
        typeof decoded.sub !== "string" ||
        !/^[a-f0-9]{24}$/i.test(decoded.sub) ||
        !Number.isSafeInteger(decoded.version) ||
        decoded.version < 0
    ) {
        throw new ApiError(
            401,
            "Invalid refresh token"
        );
    }

    return decoded;
};

/* ==========================================
   Create Login Session
========================================== */

const createSession = async (
    user,
    device = {}
) => {

    checkAccountStatus(user);

    const sessionId = crypto.randomUUID();

    const tokenVersion = 0;

    const accessToken = generateAccessToken(
        user,
        sessionId
    );

    const refreshToken = generateRefreshToken(
        user,
        sessionId,
        tokenVersion
    );

    const decoded = jwt.decode(refreshToken);

    const expiresAt = new Date(
        decoded.exp * 1000
    );

    await Session.create({
        user: user._id,
        sessionId,
        refreshTokenHash: hashToken(refreshToken),
        tokenVersion,
        deviceName: device.deviceName || null,
        userAgent: device.userAgent
            ? String(device.userAgent).slice(0, 500)
            : null,
        ipAddress: device.ipAddress
            ? String(device.ipAddress).slice(0, 100)
            : null,
        expiresAt,
        lastUsedAt: new Date()
    });

    return {
        accessToken,
        refreshToken,
        sessionId,
        expiresAt
    };
};

/* ==========================================
   Rotate Refresh Token
========================================== */

const refreshSession = async (refreshToken) => {

    const decoded = verifyRefreshToken(
        refreshToken
    );

    const session = await Session.findOne({
        sessionId: decoded.sid,
        user: decoded.sub,
        isRevoked: false,
        expiresAt: {
            $gt: new Date()
        }
    }).select("+refreshTokenHash");

    if (!session) {
        throw new ApiError(
            401,
            "Session expired or revoked"
        );
    }

    const incomingHash = hashToken(
        refreshToken
    );

    if (
        session.refreshTokenHash !== incomingHash ||
        session.tokenVersion !== decoded.version
    ) {

        await revokeSession(
            decoded.sub,
            decoded.sid,
            "token_reuse"
        );

        throw new ApiError(
            401,
            "Refresh token reuse detected"
        );
    }

    const user = await User.findById(
        decoded.sub
    );

    checkAccountStatus(user);

    if (
        user.passwordChangedAt &&
        session.createdAt <= user.passwordChangedAt
    ) {

        await revokeSession(
            decoded.sub,
            decoded.sid,
            "password_change"
        );

        throw new ApiError(
            401,
            "Please login again"
        );
    }

    const nextVersion = session.tokenVersion + 1;

    const newAccessToken = generateAccessToken(
        user,
        session.sessionId
    );

    const newRefreshToken = generateRefreshToken(
        user,
        session.sessionId,
        nextVersion
    );

    const newDecoded = jwt.decode(
        newRefreshToken
    );

    const expiresAt = new Date(
        newDecoded.exp * 1000
    );

    const updatedSession =
        await Session.findOneAndUpdate(
            {
                _id: session._id,
                isRevoked: false,
                expiresAt: {
                    $gt: new Date()
                },
                tokenVersion: decoded.version,
                refreshTokenHash: incomingHash
            },
            {
                $set: {
                    refreshTokenHash:
                        hashToken(newRefreshToken),
                    tokenVersion: nextVersion,
                    lastUsedAt: new Date(),
                    expiresAt
                }
            },
            {
                new: true,
                runValidators: true
            }
        );

    if (!updatedSession) {
        throw new ApiError(
            401,
            "Session has changed. Please login again"
        );
    }

    return {
        accessToken: newAccessToken,
        refreshToken: newRefreshToken,
        sessionId: session.sessionId,
        expiresAt
    };
};

/* ==========================================
   Revoke Single Session
========================================== */

const revokeSession = async (
    userId,
    sessionId,
    reason = "logout"
) => {

    await Session.updateOne(
        {
            user: userId,
            sessionId,
            isRevoked: false
        },
        {
            $set: {
                isRevoked: true,
                revokedAt: new Date(),
                revokeReason: reason
            }
        },
        {
            runValidators: true
        }
    );

    return true;
};

/* ==========================================
   Revoke All User Sessions
========================================== */

const revokeAllSessions = async (
    userId,
    reason = "logout_all"
) => {

    const result = await Session.updateMany(
        {
            user: userId,
            isRevoked: false
        },
        {
            $set: {
                isRevoked: true,
                revokedAt: new Date(),
                revokeReason: reason
            }
        },
        {
            runValidators: true
        }
    );

    return {
        revokedSessions: result.modifiedCount
    };
};

/* ==========================================
   Get Active Sessions
========================================== */

const getActiveSessions = async (userId) => {

    return Session.find({
        user: userId,
        isRevoked: false,
        expiresAt: {
            $gt: new Date()
        }
    })
        .select(
            "sessionId deviceName userAgent ipAddress " +
            "lastUsedAt expiresAt createdAt"
        )
        .sort({
            lastUsedAt: -1
        })
        .lean();
};

/* ==========================================
   Exports
========================================== */

module.exports = {
    createSession,
    refreshSession,
    verifyRefreshToken,
    revokeSession,
    revokeAllSessions,
    getActiveSessions
};