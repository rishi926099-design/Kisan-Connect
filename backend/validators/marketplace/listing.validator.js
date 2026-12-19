const { body, query } = require("express-validator");

const {
    validateObjectId,
    validatePincode,
    paginationValidator,
    searchValidator,
    sortValidator
} = require("../common/common.validator");

/* ==========================================
   Constants
========================================== */

const UNITS = ["kg", "quintal", "tonne"];

const QUALITY_GRADES = ["A", "B", "C", "ungraded"];

const FARMING_TYPES = [
    "organic",
    "conventional",
    "mixed"
];

const DELIVERY_OPTIONS = [
    "self_pickup",
    "seller_delivery",
    "third_party_delivery"
];

/* ==========================================
   Listing Fields
========================================== */

const listingFields = () => [

    body("category")
        .isString()
        .bail()
        .isMongoId()
        .withMessage("Invalid category ID"),

    body("title")
        .isString()
        .bail()
        .trim()
        .isLength({ min: 3, max: 150 })
        .withMessage("Title must contain 3 to 150 characters"),

    body("description")
        .isString()
        .bail()
        .trim()
        .isLength({ min: 1, max: 3000 })
        .withMessage("Invalid listing description"),

    body("cropName")
        .isString()
        .bail()
        .trim()
        .isLength({ min: 2, max: 100 })
        .withMessage("Invalid crop name"),

    body("variety")
        .optional()
        .isString()
        .bail()
        .trim()
        .isLength({ max: 100 })
        .withMessage("Invalid crop variety"),

    /* Quantity */

    body("quantity")
        .custom(value =>
            typeof value === "number" &&
            Number.isFinite(value) &&
            value >= 0.001 &&
            /^\d+(\.\d{1,3})?$/.test(String(value))
        )
        .withMessage("Invalid quantity"),

    body("minimumOrderQuantity")
        .optional()
        .custom(value =>
            typeof value === "number" &&
            Number.isFinite(value) &&
            value >= 0.001 &&
            /^\d+(\.\d{1,3})?$/.test(String(value))
        )
        .withMessage("Invalid minimum order quantity"),

    body("unit")
        .isString()
        .bail()
        .isIn(UNITS)
        .withMessage("Invalid quantity unit"),

    /* Pricing */

    body("pricePerUnit")
        .custom(value =>
            typeof value === "number" &&
            Number.isFinite(value) &&
            value >= 0.01 &&
            /^\d+(\.\d{1,2})?$/.test(String(value)) &&
            Number.isSafeInteger(Math.round(value * 100))
        )
        .withMessage("Enter a valid price with up to 2 decimal places"),

    body("isNegotiable")
        .optional()
        .custom(value => typeof value === "boolean")
        .withMessage("isNegotiable must be true or false"),

    /* Quality Details */

    body("qualityGrade")
        .optional()
        .isString()
        .bail()
        .isIn(QUALITY_GRADES)
        .withMessage("Invalid quality grade"),

    body("farmingType")
        .optional()
        .isString()
        .bail()
        .isIn(FARMING_TYPES)
        .withMessage("Invalid farming type"),

    /* Harvest and Expiry Dates */

    body("harvestDate")
        .optional()
        .isString()
        .bail()
        .isISO8601({ strict: true })
        .withMessage("Invalid harvest date")
        .bail()
        .toDate(),

    body("expiryDate")
        .optional()
        .isString()
        .bail()
        .isISO8601({ strict: true })
        .withMessage("Invalid expiry date")
        .bail()
        .toDate(),

    /* Location */

    body("location.village")
        .optional()
        .isString()
        .bail()
        .trim()
        .isLength({ max: 100 })
        .withMessage("Invalid village name"),

    body("location.district")
        .isString()
        .bail()
        .trim()
        .isLength({ min: 2, max: 100 })
        .withMessage("Invalid district"),

    body("location.state")
        .isString()
        .bail()
        .trim()
        .isLength({ min: 2, max: 100 })
        .withMessage("Invalid state"),

    validatePincode("location.pincode"),

    /* Delivery Options */

    body("deliveryOptions")
        .optional()
        .isArray({ min: 1, max: 3 })
        .withMessage("Select valid delivery options")
        .bail()
        .custom(value => new Set(value).size === value.length)
        .withMessage("Duplicate delivery options are not allowed"),

    body("deliveryOptions.*")
        .isString()
        .bail()
        .isIn(DELIVERY_OPTIONS)
        .withMessage("Invalid delivery option"),

    /* Tags */

    body("tags")
        .optional()
        .isArray({ max: 20 })
        .withMessage("Maximum 20 tags are allowed"),

    body("tags.*")
        .isString()
        .bail()
        .trim()
        .customSanitizer(value => value.toLowerCase())
        .isLength({ min: 1, max: 50 })
        .withMessage("Invalid listing tag")
];

/* ==========================================
   Cross Field Validation
========================================== */

const listingConsistencyValidator = () => [

    body("minimumOrderQuantity")
        .optional()
        .custom((value, { req }) => {
            if (
                req.body.quantity !== undefined &&
                value > req.body.quantity
            ) {
                throw new Error(
                    "Minimum order quantity cannot exceed total quantity"
                );
            }

            return true;
        }),

    body("expiryDate")
        .optional()
        .custom((value, { req }) => {
            if (
                req.body.harvestDate &&
                new Date(value) < new Date(req.body.harvestDate)
            ) {
                throw new Error(
                    "Expiry date cannot be before harvest date"
                );
            }

            return true;
        })
];

/* ==========================================
   Create Listing
========================================== */

const createListingValidator = [

    ...listingFields(),

    ...listingConsistencyValidator()
];

/* ==========================================
   Update Listing
========================================== */

const updateListingValidator = [

    validateObjectId("id"),

    ...listingFields().map(rule => rule.optional()),

    ...listingConsistencyValidator()
];

/* ==========================================
   Get Listing By ID
========================================== */

const getListingByIdValidator = [

    validateObjectId("id")
];

/* ==========================================
   Marketplace Listings and Filters
========================================== */

const getListingsValidator = [

    ...paginationValidator,

    ...searchValidator,

    ...sortValidator([
        "createdAt",
        "updatedAt",
        "pricePerUnit",
        "availableQuantity",
        "harvestDate",
        "views"
    ]),

    query("category")
        .optional()
        .isString()
        .bail()
        .isMongoId()
        .withMessage("Invalid category ID"),

    query("cropName")
        .optional()
        .isString()
        .bail()
        .trim()
        .isLength({ min: 1, max: 100 })
        .withMessage("Invalid crop name"),

    query("sellerType")
        .optional()
        .isString()
        .bail()
        .isIn(["farmer", "fpo"])
        .withMessage("Invalid seller type"),

    query("state")
        .optional()
        .isString()
        .bail()
        .trim()
        .isLength({ min: 2, max: 100 }),

    query("district")
        .optional()
        .isString()
        .bail()
        .trim()
        .isLength({ min: 2, max: 100 }),

    query("unit")
        .optional()
        .isString()
        .bail()
        .isIn(UNITS)
        .withMessage("Invalid quantity unit"),

    query("minPrice")
        .optional()
        .isFloat({ min: 0 })
        .withMessage("Invalid minimum price")
        .bail()
        .toFloat(),

    query("maxPrice")
        .optional()
        .isFloat({ min: 0 })
        .withMessage("Invalid maximum price")
        .bail()
        .toFloat()
        .custom((value, { req }) => {
            if (
                req.query.minPrice !== undefined &&
                value < Number(req.query.minPrice)
            ) {
                throw new Error(
                    "Maximum price cannot be less than minimum price"
                );
            }

            return true;
        }),

    query("qualityGrade")
        .optional()
        .isString()
        .bail()
        .isIn(QUALITY_GRADES)
        .withMessage("Invalid quality grade"),

    query("farmingType")
        .optional()
        .isString()
        .bail()
        .isIn(FARMING_TYPES)
        .withMessage("Invalid farming type"),

    query("isOrganicCertified")
        .optional()
        .isString()
        .bail()
        .isIn(["true", "false"])
        .bail()
        .toBoolean(true),

    query("isNegotiable")
        .optional()
        .isString()
        .bail()
        .isIn(["true", "false"])
        .bail()
        .toBoolean(true),

    query("deliveryOption")
        .optional()
        .isString()
        .bail()
        .isIn(DELIVERY_OPTIONS)
        .withMessage("Invalid delivery option")
];

/* ==========================================
   Get Seller's Own Listings
========================================== */

const getMyListingsValidator = [

    ...getListingsValidator,

    query("status")
        .optional()
        .isString()
        .bail()
        .isIn([
            "draft",
            "pending",
            "active",
            "sold_out",
            "expired",
            "rejected",
            "inactive"
        ])
        .withMessage("Invalid listing status")
];

/* ==========================================
   Publish Listing
========================================== */

const publishListingValidator = [

    validateObjectId("id")
];

/* ==========================================
   Update Listing Status
========================================== */

const updateListingStatusValidator = [

    validateObjectId("id"),

    body("status")
        .isString()
        .bail()
        .isIn(["inactive"])
        .withMessage("Invalid seller listing status")
];

/* ==========================================
   Delete Listing
========================================== */

const deleteListingValidator = [

    validateObjectId("id")
];

/* ==========================================
   Exports
========================================== */

module.exports = {
    createListingValidator,
    updateListingValidator,
    getListingByIdValidator,
    getListingsValidator,
    getMyListingsValidator,
    publishListingValidator,
    updateListingStatusValidator,
    deleteListingValidator
};
