const User = require("../../models/auth/user.model");
const OTP = require("../../models/auth/otp.model");

const ApiError = require("../../utils/ApiError");

const {
    generateOTP,
    hashOTP,
    verifyOTP,
    generateOTPExpiry
} = require("../../utils/generateOTP");

/* ==========================================
   OTP Configuration
========================================== */

const OTP_LENGTH = 6;
const OTP_EXPIRY_MINUTES = 5;
const MAX_ATTEMPTS = 5;
const RESEND_COOLDOWN_MS = 60 * 1000;

const ALLOWED_PURPOSES = [
    "email_verification",
    "password_reset"
];

/* ==========================================
   Validate Purpose
========================================== */

const validatePurpose = (purpose) => {
    if (!ALLOWED_PURPOSES.includes(purpose)) {
        throw new ApiError(400, "Invalid OTP purpose");
    }
};

/* ==========================================
   Find Eligible User
========================================== */

const findEligibleUser = async (email) => {
    return User.findOne({
        email: email.trim().toLowerCase(),
        isActive: true,
        isBlocked: false,
        deletedAt: null
    });
};

/* ==========================================
   Create OTP
========================================== */

const createOTP = async (email, purpose) => {

    validatePurpose(purpose);

    const user = await findEligibleUser(email);

    if (!user) {
        return null;
    }

    if (
        purpose === "email_verification" &&
        user.isEmailVerified
    ) {
        return null;
    }

    const now = new Date();

    const cooldownTime = new Date(
        now.getTime() - RESEND_COOLDOWN_MS
    );

    const otp = generateOTP(OTP_LENGTH);
    const otpHash = hashOTP(otp);

    const expiresAt = generateOTPExpiry(
        OTP_EXPIRY_MINUTES
    );

    try {
        await OTP.findOneAndUpdate(
            {
                user: user._id,
                purpose,
                lastSentAt: {
                    $lte: cooldownTime
                }
            },
            {
                $set: {
                    email: user.email,
                    otpHash,
                    expiresAt,
                    attempts: 0,
                    isUsed: false,
                    usedAt: null,
                    lastSentAt: now
                }
            },
            {
                upsert: true,
                new: true,
                runValidators: true
            }
        );

    } catch (error) {

        if (error.code === 11000) {
            throw new ApiError(
                429,
                "Please wait before requesting another OTP"
            );
        }

        throw error;
    }

    // Internal email delivery only.
    return {
        userId: user._id,
        email: user.email,
        otp,
        purpose,
        expiresAt
    };
};

/* ==========================================
   Consume OTP
========================================== */

const consumeOTP = async (email, purpose, otp) => {

    validatePurpose(purpose);

    if (
        typeof otp !== "string" ||
        !/^\d{6}$/.test(otp)
    ) {
        throw new ApiError(
            400,
            "Invalid or expired OTP"
        );
    }

    const user = await findEligibleUser(email);

    if (!user) {
        throw new ApiError(
            400,
            "Invalid or expired OTP"
        );
    }

    const record = await OTP.findOneAndUpdate(
        {
            user: user._id,
            email: user.email,
            purpose,
            isUsed: false,
            expiresAt: {
                $gt: new Date()
            },
            attempts: {
                $lt: MAX_ATTEMPTS
            }
        },
        {
            $inc: {
                attempts: 1
            }
        },
        {
            new: true
        }
    ).select("+otpHash");

    if (!record) {
        throw new ApiError(
            400,
            "Invalid or expired OTP"
        );
    }

    const isValid = verifyOTP(
        otp,
        record.otpHash
    );

    if (!isValid) {
        throw new ApiError(
            400,
            "Invalid or expired OTP"
        );
    }

    const consumed = await OTP.findOneAndUpdate(
        {
            _id: record._id,
            otpHash: record.otpHash,
            lastSentAt: record.lastSentAt,
            isUsed: false,
            expiresAt: {
                $gt: new Date()
            }
        },
        {
            $set: {
                isUsed: true,
                usedAt: new Date()
            }
        },
        {
            new: true
        }
    );

    if (!consumed) {
        throw new ApiError(
            400,
            "Invalid or expired OTP"
        );
    }

    return {
        userId: user._id,
        email: user.email,
        purpose,
        verified: true
    };
};

/* ==========================================
   Delete User OTPs
========================================== */

const deleteUserOTPs = async (userId) => {

    await OTP.deleteMany({
        user: userId
    });

    return true;
};

/* ==========================================
   Exports
========================================== */

module.exports = {
    createOTP,
    consumeOTP,
    deleteUserOTPs
};