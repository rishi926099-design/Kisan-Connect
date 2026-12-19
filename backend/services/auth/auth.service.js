const User = require("../../models/auth/user.model");
const EmailService = require("../notifications/email.service");

const ApiError = require("../../utils/ApiError");

const TokenService = require("./token.service");
const OTPService = require("./otp.service");

/* ==========================================
   Constants
========================================== */

const ALLOWED_ROLES = [
    "farmer",
    "buyer",
    "fpo"
];

/* ==========================================
   Sanitize User Response
========================================== */

const sanitizeUser = (user) => {

    const userData = user.toObject();

    delete userData.password;
    delete userData.__v;
    delete userData.passwordChangedAt;
    delete userData.deletedAt;

    return userData;
};

/* ==========================================
   Check Account Status
========================================== */

const checkAccountStatus = (user) => {

    if (!user || user.deletedAt) {
        throw new ApiError(
            401,
            "Invalid account credentials"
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
};

/* ==========================================
   Register User
========================================== */

const registerUser = async (data) => {

    const {
        fullName,
        email,
        phone,
        password,
        role
    } = data;

    if (!ALLOWED_ROLES.includes(role)) {
        throw new ApiError(
            400,
            "Invalid registration role"
        );
    }

    const normalizedEmail =
        email.trim().toLowerCase();

    const normalizedPhone = phone.trim();

    const existingUser = await User.findOne({
        $or: [
            { email: normalizedEmail },
            { phone: normalizedPhone }
        ]
    });

    if (existingUser) {
        throw new ApiError(
            409,
            "Email or phone number already registered"
        );
    }

    let user;

    try {

        user = await User.create({
            fullName: fullName.trim(),
            email: normalizedEmail,
            phone: normalizedPhone,
            password,
            role
        });

    } catch (error) {

        if (error.code === 11000) {
            throw new ApiError(
                409,
                "Email or phone number already registered"
            );
        }

        throw error;
    }

    return sanitizeUser(user);
};

/* ==========================================
   Login User
========================================== */
const loginUser = async (data, device = {}) => {

    const { email, password } = data;

    const user = await User.findOne({
        email: email.trim().toLowerCase()
    }).select("+password");

    if (!user || user.deletedAt) {
        throw new ApiError(
            401,
            "Invalid email or password"
        );
    }

    const isPasswordValid =
        await user.comparePassword(password);

    if (!isPasswordValid) {
        throw new ApiError(
            401,
            "Invalid email or password"
        );
    }

    checkAccountStatus(user);

    user.lastLogin = new Date();

    await user.save();

    const session = await TokenService.createSession(
        user,
        device
    );

    return {
        user: sanitizeUser(user),
        accessToken: session.accessToken,
        refreshToken: session.refreshToken,
        sessionId: session.sessionId,
        expiresAt: session.expiresAt
    };
};


/* ==========================================
   Get Current User
========================================== */

const getCurrentUser = async (userId) => {

    const user = await User.findById(userId);

    if (!user || user.deletedAt) {
        throw new ApiError(
            404,
            "User not found"
        );
    }

    checkAccountStatus(user);

    return sanitizeUser(user);
};

/* ==========================================
   Change Password
========================================== */
/* ==========================================
   Refresh Access Token
========================================== */

const refreshAccessToken = async (refreshToken) => {

    if (
        typeof refreshToken !== "string" ||
        !refreshToken.trim()
    ) {
        throw new ApiError(
            401,
            "Refresh token is required"
        );
    }

    return TokenService.refreshSession(
        refreshToken
    );
};

/* ==========================================
   Logout Current Device
========================================== */

const logoutUser = async (userId, sessionId) => {

    if (!sessionId) {
        throw new ApiError(
            400,
            "Session ID is required"
        );
    }

    await TokenService.revokeSession(
        userId,
        sessionId,
        "logout"
    );

    return {
        message: "Logged out successfully"
    };
};

/* ==========================================
   Logout All Devices
========================================== */

const logoutAllDevices = async (userId) => {

    const result =
        await TokenService.revokeAllSessions(
            userId,
            "logout_all"
        );

    return {
        message: "Logged out from all devices",
        revokedSessions: result.revokedSessions
    };
};

/* ==========================================
   Get Active Sessions
========================================== */

const getActiveSessions = async (userId) => {

    const sessions =
        await TokenService.getActiveSessions(userId);

    return {
        totalSessions: sessions.length,
        sessions
    };
};

/* ==========================================
   Revoke Specific Device Session
========================================== */

const revokeDeviceSession = async (
    userId,
    sessionId
) => {

    if (!sessionId) {
        throw new ApiError(
            400,
            "Session ID is required"
        );
    }

    await TokenService.revokeSession(
        userId,
        sessionId,
        "logout"
    );

    return {
        message: "Device session revoked successfully"
    };
};

/* ==========================================
   Change Password
========================================== */

const changePassword = async (userId, data) => {

    const {
        currentPassword,
        newPassword
    } = data;

    const user = await User.findById(
        userId
    ).select("+password");

    checkAccountStatus(user);

    const isPasswordValid =
        await user.comparePassword(currentPassword);

    if (!isPasswordValid) {
        throw new ApiError(
            401,
            "Current password is incorrect"
        );
    }

    const isSamePassword =
        await user.comparePassword(newPassword);

    if (isSamePassword) {
        throw new ApiError(
            400,
            "New password must be different"
        );
    }

    user.password = newPassword;

    // Password hashing is handled by User Model.

    await user.save();

    // Revoke all existing login sessions.

    await TokenService.revokeAllSessions(
        userId,
        "password_change"
    );

    return {
        message: "Password changed successfully",
        loginRequired: true
    };
};
/* ==========================================
   Send OTP
========================================== */

const sendOTP = async (data) => {

    const { email, purpose } = data;

    try {

        const result = await OTPService.createOTP(
            email,
            purpose
        );

        if (result) {

            await EmailService.sendOTPEmail(
                result.email,
                result.otp,
                result.purpose
            );
        }

    } catch (error) {

        if (
            error.statusCode !== 429 &&
            error.statusCode !== 503
        ) {
            throw error;
        }

        console.warn(
            "OTP request could not be completed:",
            error.statusCode
        );
    }

    return {
        message:
            "If the account is eligible, an OTP will be sent."
    };
};

/* ==========================================
   Forgot Password
========================================== */

const forgotPassword = async (data) => {

    return sendOTP({
        email: data.email,
        purpose: "password_reset"
    });
};
/* ==========================================
   Verify Email
========================================== */

const verifyEmail = async (data) => {

    const { email, otp } = data;

    const result = await OTPService.consumeOTP(
        email,
        "email_verification",
        otp
    );

    const user = await User.findOneAndUpdate(
        {
            _id: result.userId,
            email: result.email,
            isActive: true,
            isBlocked: false,
            deletedAt: null
        },
        {
            $set: {
                isEmailVerified: true
            }
        },
        {
            new: true,
            runValidators: true
        }
    );

    checkAccountStatus(user);

    return {
        message: "Email verified successfully",
        user: sanitizeUser(user)
    };
};

/* ==========================================
   Reset Password
========================================== */

const resetPassword = async (data) => {

    const {
        email,
        otp,
        newPassword,
        confirmPassword
    } = data;

    if (newPassword !== confirmPassword) {
        throw new ApiError(
            400,
            "Passwords do not match"
        );
    }

    const result = await OTPService.consumeOTP(
        email,
        "password_reset",
        otp
    );

    const user = await User.findOne({
        _id: result.userId,
        email: result.email
    }).select("+password");

    checkAccountStatus(user);

    const isSamePassword =
        await user.comparePassword(newPassword);

    if (isSamePassword) {
        throw new ApiError(
            400,
            "New password must be different"
        );
    }

    user.password = newPassword;

    // User Model handles password hashing.

    await user.save();

    // Revoke all existing sessions.

    await TokenService.revokeAllSessions(
        user._id,
        "password_reset"
    );

    // Remove remaining OTP records.

    await OTPService.deleteUserOTPs(user._id);

    // Send security notification.

    try {

        await EmailService.sendPasswordChangedEmail(
            user.email,
            user.fullName
        );

    } catch (error) {

        console.warn(
            "Password notification failed:",
            error.statusCode || error.name
        );
    }

    return {
        message: "Password reset successfully",
        loginRequired: true
    };
};
/* ==========================================
   Exports
========================================== */
module.exports = {
    registerUser,
    loginUser,
    getCurrentUser,
    changePassword,
    refreshAccessToken,
    logoutUser,
    logoutAllDevices,
    getActiveSessions,
    revokeDeviceSession,
    sendOTP,
    forgotPassword,
    verifyEmail,
    resetPassword
};