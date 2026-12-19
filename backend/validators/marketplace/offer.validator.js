const { body, query } = require("express-validator");

const {
    validateObjectId,
    paginationValidator,
    sortValidator
} = require("../common/common.validator");

/* ==========================================
   Constants
========================================== */

const OFFER_STATUSES = [
    "pending",
    "countered",
    "accepted",
    "rejected",
    "cancelled",
    "expired",
    "converted"
];

const UNITS = ["kg", "quintal", "tonne"];

/* ==========================================
   Reusable Price Validation
========================================== */

const validatePrice = (field) => {

    return body(field)
        .custom(value =>
            typeof value === "number" &&
            Number.isFinite(value) &&
            value >= 0.01 &&
            /^\d+(\.\d{1,2})?$/.test(String(value)) &&
            Number.isSafeInteger(Math.round(value * 100))
        )
        .withMessage(
            `${field} must be a valid positive price`
        );
};

/* ==========================================
   Create Offer
========================================== */

const createOfferValidator = [

    body("listing")
        .isString()
        .bail()
        .isMongoId()
        .withMessage("Invalid listing ID"),

    body("quantity")
        .custom(value =>
            typeof value === "number" &&
            Number.isFinite(value) &&
            value >= 0.001 &&
            /^\d+(\.\d{1,3})?$/.test(String(value)) &&
            Number.isSafeInteger(Math.round(value * 1000))
        )
        .withMessage("Invalid offer quantity"),

    body("unit")
        .isString()
        .bail()
        .isIn(UNITS)
        .withMessage("Invalid quantity unit"),

    validatePrice("offeredPricePerUnit"),

    body("message")
        .optional()
        .isString()
        .bail()
        .trim()
        .isLength({ max: 1000 })
        .withMessage("Message cannot exceed 1000 characters")
];

/* ==========================================
   Counter Offer
========================================== */

const counterOfferValidator = [

    validateObjectId("id"),

    validatePrice("counterPricePerUnit"),

    body("sellerResponse")
        .optional()
        .isString()
        .bail()
        .trim()
        .isLength({ max: 1000 })
        .withMessage(
            "Seller response cannot exceed 1000 characters"
        )
];

/* ==========================================
   Accept Offer
========================================== */

const acceptOfferValidator = [

    validateObjectId("id")
];

/* ==========================================
   Accept Counter Offer
========================================== */

const acceptCounterOfferValidator = [

    validateObjectId("id")
];

/* ==========================================
   Reject Offer
========================================== */

const rejectOfferValidator = [

    validateObjectId("id"),

    body("rejectionReason")
        .optional()
        .isString()
        .bail()
        .trim()
        .isLength({ min: 1, max: 500 })
        .withMessage(
            "Rejection reason must contain 1 to 500 characters"
        )
];

/* ==========================================
   Cancel Offer
========================================== */

const cancelOfferValidator = [

    validateObjectId("id")
];

/* ==========================================
   Get Offer By ID
========================================== */

const getOfferByIdValidator = [

    validateObjectId("id")
];

/* ==========================================
   Offer Filters
========================================== */

const offerFilters = () => [

    ...paginationValidator,

    ...sortValidator([
        "createdAt",
        "updatedAt",
        "offeredPricePerUnit",
        "quantity",
        "expiresAt"
    ]),

    query("status")
        .optional()
        .isString()
        .bail()
        .isIn(OFFER_STATUSES)
        .withMessage("Invalid offer status"),

    query("listing")
        .optional()
        .isString()
        .bail()
        .isMongoId()
        .withMessage("Invalid listing ID")
];

/* ==========================================
   Get Buyer's Sent Offers
========================================== */

const getSentOffersValidator = [

    ...offerFilters()
];

/* ==========================================
   Get Seller's Received Offers
========================================== */

const getReceivedOffersValidator = [

    ...offerFilters()
];

/* ==========================================
   Get Offers For Listing
========================================== */

const getListingOffersValidator = [

    validateObjectId("listingId"),

    ...offerFilters()
];

/* ==========================================
   Convert Accepted Offer To Order
========================================== */

const convertOfferValidator = [

    validateObjectId("id")
];

/* ==========================================
   Exports
========================================== */

module.exports = {
    createOfferValidator,
    counterOfferValidator,
    acceptOfferValidator,
    acceptCounterOfferValidator,
    rejectOfferValidator,
    cancelOfferValidator,
    getOfferByIdValidator,
    getSentOffersValidator,
    getReceivedOffersValidator,
    getListingOffersValidator,
    convertOfferValidator
};