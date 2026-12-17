const { rateLimit } = require("express-rate-limit");
const ApiError = require("../utils/ApiError");


// Reusable rate limiter

const createRateLimiter = ({
    windowMs,
    limit,
    message,
    skipSuccessfulRequests = false
}) => {

    return rateLimit({
        windowMs,
        limit,
        standardHeaders: "draft-7",
        legacyHeaders: false,
        skipSuccessfulRequests,

        handler: (req, res, next) => {
            next(new ApiError(429, message));
        }
    });
};


// General API rate limiter

const apiLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    limit: 300,
    message: "Too many requests. Please try again later"
});


// Login rate limiter

const loginLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    skipSuccessfulRequests: true,
    message: "Too many login attempts. Try again after 15 minutes"
});


// Registration rate limiter

const registerLimiter = createRateLimiter({
    windowMs: 60 * 60 * 1000,
    limit: 5,
    message: "Too many registration attempts. Try again later"
});


// OTP rate limiter

const otpLimiter = createRateLimiter({
    windowMs: 10 * 60 * 1000,
    limit: 5,
    message: "Too many OTP requests. Try again after 10 minutes"
});


// Password reset rate limiter

const passwordResetLimiter = createRateLimiter({
    windowMs: 60 * 60 * 1000,
    limit: 5,
    message: "Too many password reset attempts"
});


// Payment rate limiter

const paymentLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    message: "Too many payment requests. Please try again later"
});


// Upload rate limiter

const uploadLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    message: "Upload limit exceeded. Please try again later"
});


module.exports = {
    createRateLimiter,
    apiLimiter,
    loginLimiter,
    registerLimiter,
    otpLimiter,
    passwordResetLimiter,
    paymentLimiter,
    uploadLimiter
};