const { body, query } = require("express-validator");

const {
    validateObjectId,
    validatePincode,
    paginationValidator,
    searchValidator,
    sortValidator
} = require("../common/common.validator");

/* ==========================================
   Buyer Types
========================================== */

const BUYER_TYPES = [
    "individual",
    "retailer",
    "wholesaler",
    "restaurant",
    "processor",
    "exporter"
];

/* ==========================================
   Buyer Profile Fields
========================================== */

const buyerProfileFields = () => [

    body("buyerType")
        .isString()
        .bail()
        .isIn(BUYER_TYPES)
        .withMessage("Invalid buyer type"),

    body("businessName")
        .optional()
        .isString()
        .bail()
        .trim()
        .isLength({ max: 150 })
        .withMessage("Business name cannot exceed 150 characters"),

    body("gstNumber")
        .optional()
        .isString()
        .bail()
        .trim()
        .customSanitizer(value => value.toUpperCase())
        .matches(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/)
        .withMessage("Invalid GST number"),

    body("address.street")
        .optional()
        .isString()
        .bail()
        .trim()
        .isLength({ max: 200 })
        .withMessage("Street address cannot exceed 200 characters"),

    body("address.city")
        .isString()
        .bail()
        .trim()
        .isLength({ min: 2, max: 100 })
        .withMessage("Enter a valid city"),

    body("address.district")
        .isString()
        .bail()
        .trim()
        .isLength({ min: 2, max: 100 })
        .withMessage("Enter a valid district"),

    body("address.state")
        .isString()
        .bail()
        .trim()
        .isLength({ min: 2, max: 100 })
        .withMessage("Enter a valid state"),

    validatePincode("address.pincode"),

    body("preferredCategories")
        .optional()
        .isArray({ max: 50 })
        .withMessage("Maximum 50 categories are allowed"),

    body("preferredCategories.*")
        .isString()
        .bail()
        .isMongoId()
        .withMessage("Invalid category ID"),

    body("preferredLanguage")
        .optional()
        .isString()
        .bail()
        .trim()
        .isLength({ min: 2, max: 50 })
        .withMessage("Invalid preferred language")
];

/* ==========================================
   Create Buyer Profile
========================================== */

const createBuyerValidator = buyerProfileFields();

/* ==========================================
   Update Buyer Profile
========================================== */

const updateBuyerValidator = [
    ...buyerProfileFields().map(rule => rule.optional())
];

/* ==========================================
   Get Buyer By ID
========================================== */

const getBuyerByIdValidator = [
    validateObjectId("id")
];

/* ==========================================
   Get Buyers and Filters
========================================== */

const getBuyersValidator = [

    ...paginationValidator,

    ...searchValidator,

    ...sortValidator([
        "createdAt",
        "updatedAt",
        "trustScore",
        "averageRating",
        "totalOrders"
    ]),

    query("buyerType")
        .optional()
        .isString()
        .bail()
        .isIn(BUYER_TYPES)
        .withMessage("Invalid buyer type"),

    query("state")
        .optional()
        .isString()
        .bail()
        .trim()
        .isLength({ min: 2, max: 100 })
        .withMessage("Invalid state"),

    query("district")
        .optional()
        .isString()
        .bail()
        .trim()
        .isLength({ min: 2, max: 100 })
        .withMessage("Invalid district"),

    query("city")
        .optional()
        .isString()
        .bail()
        .trim()
        .isLength({ min: 2, max: 100 })
        .withMessage("Invalid city"),

    query("category")
        .optional()
        .isString()
        .bail()
        .isMongoId()
        .withMessage("Invalid category ID"),

    query("minRating")
        .optional()
        .isFloat({ min: 0, max: 5 })
        .withMessage("Rating must be between 0 and 5")
        .toFloat()
];

/* ==========================================
   Exports
========================================== */

module.exports = {
    createBuyerValidator,
    updateBuyerValidator,
    getBuyerByIdValidator,
    getBuyersValidator
};
