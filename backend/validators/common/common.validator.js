const { body, param, query } = require("express-validator");

/* ==========================================
   MongoDB Object ID Validation
========================================== */

const validateObjectId = (field = "id") => {
    return param(field)
        .isMongoId()
        .withMessage(`Invalid ${field}`);
};

/* ==========================================
   Pagination Validation
========================================== */

const paginationValidator = [
    query("page")
        .optional()
        .isInt({ min: 1, max: 10000 })
        .withMessage("Page must be between 1 and 10000")
        .toInt(),

    query("limit")
        .optional()
        .isInt({ min: 1, max: 100 })
        .withMessage("Limit must be between 1 and 100")
        .toInt()
];

/* ==========================================
   Search Validation
========================================== */

const searchValidator = [
    query("search")
        .optional()
        .isString()
        .bail()
        .trim()
        .isLength({ min: 1, max: 100 })
        .withMessage("Search must contain 1 to 100 characters")
];

/* ==========================================
   Sorting Validation
========================================== */

const sortValidator = (
    allowedFields = ["createdAt", "updatedAt"]
) => [
    query("sortBy")
        .optional()
        .isIn(allowedFields)
        .withMessage("Invalid sorting field"),

    query("sortOrder")
        .optional()
        .isIn(["asc", "desc"])
        .withMessage("Sort order must be asc or desc")
];

/* ==========================================
   Phone Number Validation
========================================== */

const validatePhone = (field = "phone") => {
    return body(field)
        .isString()
        .bail()
        .trim()
        .matches(/^[6-9]\d{9}$/)
        .withMessage("Enter a valid Indian mobile number");
};

/* ==========================================
   Email Validation
========================================== */

const validateEmail = (field = "email") => {
    return body(field)
        .isString()
        .bail()
        .trim()
        .isEmail()
        .withMessage("Enter a valid email address")
        .bail()
        .customSanitizer(value => value.toLowerCase());
};

/* ==========================================
   Pincode Validation
========================================== */

const validatePincode = (field = "pincode") => {
    return body(field)
        .isString()
        .bail()
        .trim()
        .matches(/^[1-9]\d{5}$/)
        .withMessage("Enter a valid 6-digit Indian pincode");
};

/* ==========================================
   Password Validation
========================================== */

const validatePassword = (field = "password") => {
    return body(field)
        .isString()
        .bail()
        .isLength({ min: 8 })
        .withMessage("Password must contain at least 8 characters")
        .bail()
        .custom(value => {
            if (Buffer.byteLength(value, "utf8") > 72) {
                throw new Error("Password must not exceed 72 bytes");
            }

            return true;
        });
};

/* ==========================================
   Boolean Validation
========================================== */

const validateBoolean = (field) => {
    return body(field)
        .custom(value => {
            if (typeof value !== "boolean") {
                throw new Error(`${field} must be true or false`);
            }

            return true;
        });
};

/* ==========================================
   Exports
========================================== */

module.exports = {
    validateObjectId,
    paginationValidator,
    searchValidator,
    sortValidator,
    validatePhone,
    validateEmail,
    validatePincode,
    validatePassword,
    validateBoolean
};
