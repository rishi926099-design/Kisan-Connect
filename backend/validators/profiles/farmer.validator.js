const { body, query } = require("express-validator");

const {
    validateObjectId,
    validatePincode,
    paginationValidator,
    searchValidator,
    sortValidator
} = require("../common/common.validator");

/* ==========================================
   Farmer Profile Validation
========================================== */

const farmerProfileFields = () => [

    body("address.village")
        .isString()
        .bail()
        .trim()
        .isLength({ min: 1, max: 100 })
        .withMessage("Enter a valid village name"),

    body("address.district")
        .isString()
        .bail()
        .trim()
        .isLength({ min: 2, max: 100 })
        .withMessage("Enter a valid district name"),

    body("address.state")
        .isString()
        .bail()
        .trim()
        .isLength({ min: 2, max: 100 })
        .withMessage("Enter a valid state name"),

    validatePincode("address.pincode"),

    body("landDetails.totalLand")
        .optional()
        .isFloat({ min: 0 })
        .withMessage("Land area cannot be negative")
        .toFloat(),

    body("landDetails.unit")
        .optional()
        .isString()
        .bail()
        .isIn(["acre", "hectare", "bigha"])
        .withMessage("Invalid land measurement unit"),

    body("landDetails.ownershipType")
        .optional()
        .isString()
        .bail()
        .isIn(["owned", "leased", "both"])
        .withMessage("Invalid land ownership type"),

    body("farmingType")
        .optional()
        .isString()
        .bail()
        .isIn(["organic", "conventional", "mixed"])
        .withMessage("Invalid farming type"),

    body("crops")
        .optional()
        .isArray({ max: 50 })
        .withMessage("Maximum 50 crops are allowed"),

    body("crops.*")
        .isString()
        .bail()
        .trim()
        .isLength({ min: 1, max: 100 })
        .withMessage("Invalid crop name"),

    body("farmingExperience")
        .optional()
        .isInt({ min: 0, max: 100 })
        .withMessage("Invalid farming experience")
        .toInt(),

    body("preferredLanguage")
        .optional()
        .isString()
        .bail()
        .trim()
        .isLength({ min: 2, max: 50 })
        .withMessage("Invalid preferred language")
];

/* ==========================================
   Create Farmer Profile
========================================== */

const createFarmerValidator = farmerProfileFields();

/* ==========================================
   Update Farmer Profile
========================================== */

const updateFarmerValidator = [

    ...farmerProfileFields().map(rule => rule.optional())
];

/* ==========================================
   Get Farmer By ID
========================================== */

const getFarmerByIdValidator = [

    validateObjectId("id")
];

/* ==========================================
   Farmer Search and Filters
========================================== */

const getFarmersValidator = [

    ...paginationValidator,

    ...searchValidator,

    ...sortValidator([
        "createdAt",
        "updatedAt",
        "trustScore",
        "averageRating",
        "farmingExperience"
    ]),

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

    query("crop")
        .optional()
        .isString()
        .bail()
        .trim()
        .isLength({ min: 1, max: 100 })
        .withMessage("Invalid crop name"),

    query("farmingType")
        .optional()
        .isString()
        .bail()
        .isIn(["organic", "conventional", "mixed"])
        .withMessage("Invalid farming type"),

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
    createFarmerValidator,
    updateFarmerValidator,
    getFarmerByIdValidator,
    getFarmersValidator
};