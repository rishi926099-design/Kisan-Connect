const crypto = require("crypto");


// Generate secure OTP

const generateOTP = (length = 6) => {

    if (
        !Number.isInteger(length) ||
        length < 4 ||
        length > 8
    ) {
        throw new Error("OTP length must be between 4 and 8");
    }

    return crypto
        .randomInt(0, 10 ** length)
        .toString()
        .padStart(length, "0");
};


// Hash OTP before storing in database

const hashOTP = (otp) => {

    const secret = process.env.OTP_SECRET;

    if (!secret) {
        throw new Error("OTP_SECRET is missing");
    }

    return crypto
        .createHmac("sha256", secret)
        .update(String(otp))
        .digest("hex");
};


// Verify OTP securely

const verifyOTP = (otp, hashedOTP) => {

    if (
        typeof hashedOTP !== "string" ||
        !/^[a-f0-9]{64}$/i.test(hashedOTP)
    ) {
        return false;
    }

    const generatedHash = hashOTP(otp);

    return crypto.timingSafeEqual(
        Buffer.from(generatedHash, "hex"),
        Buffer.from(hashedOTP, "hex")
    );
};


// Generate OTP expiry time

const generateOTPExpiry = (minutes = 5) => {

    if (!Number.isFinite(minutes) || minutes <= 0) {
        throw new Error("Invalid OTP expiry duration");
    }

    return new Date(
        Date.now() + minutes * 60 * 1000
    );
};


module.exports = {
    generateOTP,
    hashOTP,
    verifyOTP,
    generateOTPExpiry
};