const jwt = require("jsonwebtoken");
const { randomUUID } = require("crypto");

const generateAccessToken = (user) => {
    if (!process.env.ACCESS_TOKEN_SECRET) {
        throw new Error("ACCESS_TOKEN_SECRET is missing");
    }

    return jwt.sign(
        {
            sub: user._id.toString(),
            role: user.role,
            type: "access"
        },
        process.env.ACCESS_TOKEN_SECRET,
        {
            algorithm: "HS256",
            expiresIn: process.env.ACCESS_TOKEN_EXPIRY || "15m",
            jwtid: randomUUID(),
            issuer: "kisan-connect"
        }
    );
};

const generateRefreshToken = (user) => {
    if (!process.env.REFRESH_TOKEN_SECRET) {
        throw new Error("REFRESH_TOKEN_SECRET is missing");
    }

    return jwt.sign(
        {
            sub: user._id.toString(),
            type: "refresh"
        },
        process.env.REFRESH_TOKEN_SECRET,
        {
            algorithm: "HS256",
            expiresIn: process.env.REFRESH_TOKEN_EXPIRY || "7d",
            jwtid: randomUUID(),
            issuer: "kisan-connect"
        }
    );
};

const generateTokens = (user) => {
    return {
        accessToken: generateAccessToken(user),
        refreshToken: generateRefreshToken(user)
    };
};

module.exports = {
    generateAccessToken,
    generateRefreshToken,
    generateTokens
};