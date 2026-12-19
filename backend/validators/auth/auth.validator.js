const { body } = require("express-validator");

const {
    validateEmail,
    validatePhone,
    validatePassword
} = require("../common/common.validator");

/* ==========================================
   Registration Validation
========================================== */

const registerValidator = [

    body("fullName")
        .isString()
        .bail()
        .trim()
        .isLength({ min: 3, max: 100 })
        .withMessage("Full name must contain 3 to 100 characters"),

    validateEmail(),

    validatePhone(),

    validatePassword(),

    body("role")
        .isString()
        .bail()
        .isIn(["farmer", "buyer", "fpo"])
        .withMessage("Invalid registration role")
];

/* ==========================================
   Login Validation
========================================== */

const loginValidator = [

    validateEmail(),

    body("password")
        .isString()
        .bail()
        .notEmpty()
        .withMessage("Password is required")
        .bail()
        .custom(value => Buffer.byteLength(value, "utf8") <= 72)
        .withMessage("Invalid password")
];

/* ==========================================
   Refresh Token Validation
========================================== */

const refreshTokenValidator = [

    body("refreshToken")
        .isString()
        .bail()
        .isLength({ max: 4096 })
        .bail()
        .isJWT()
        .withMessage("Invalid refresh token")
];

/* ==========================================
   Send OTP Validation
========================================== */

const sendOTPValidator = [

    validateEmail(),

    body("purpose")
        .isIn(["email_verification", "password_reset"])
        .withMessage("Invalid OTP purpose")
];

/* ==========================================
   Verify OTP Validation
========================================== */

const verifyOTPValidator = [

    ...sendOTPValidator,

    body("otp")
        .isString()
        .bail()
        .matches(/^\d{6}$/)
        .withMessage("OTP must contain exactly 6 digits")
];

/* ==========================================
   Forgot Password Validation
========================================== */

const forgotPasswordValidator = [

    validateEmail()
];

/* ==========================================
   Reset Password Validation
========================================== */

const resetPasswordValidator = [

    validateEmail(),

    body("otp")
        .isString()
        .bail()
        .matches(/^\d{6}$/)
        .withMessage("Invalid OTP"),

    validatePassword("newPassword"),

    body("confirmPassword")
        .isString()
        .bail()
        .custom((value, { req }) => {
            if (value !== req.body.newPassword) {
                throw new Error("Passwords do not match");
            }

            return true;
        })
];

/* ==========================================
   Change Password Validation
========================================== */

const changePasswordValidator = [

    body("currentPassword")
        .isString()
        .bail()
        .notEmpty()
        .withMessage("Current password is required")
        .bail()
        .custom(value => Buffer.byteLength(value, "utf8") <= 72)
        .withMessage("Invalid current password"),

    validatePassword("newPassword")
        .custom((value, { req }) => {
            if (value === req.body.currentPassword) {
                throw new Error(
                    "New password must be different from current password"
                );
            }

            return true;
        }),

    body("confirmPassword")
        .isString()
        .bail()
        .custom((value, { req }) => {
            if (value !== req.body.newPassword) {
                throw new Error("Passwords do not match");
            }

            return true;
        })
];

/* ==========================================
   Exports
========================================== */

module.exports = {
    registerValidator,
    loginValidator,
    refreshTokenValidator,
    sendOTPValidator,
    verifyOTPValidator,
    forgotPasswordValidator,
    resetPasswordValidator,
    changePasswordValidator
};