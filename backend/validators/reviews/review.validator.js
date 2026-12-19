const { body, query } = require("express-validator");

const {
    validateObjectId,
    paginationValidator,
    sortValidator
} = require("../common/common.validator");

/* ==========================================
   Constants
========================================== */

const REVIEW_TYPES = [
    "buyer_to_seller",
    "seller_to_buyer"
];

const REVIEW_STATUSES = [
    "pending",
    "published",
    "hidden",
    "rejected"
];

/* ==========================================
   Reusable Rating Validation
========================================== */

const validateRating = (field) => {

    return body(field)
        .custom(value =>
            Number.isInteger(value) &&
            value >= 1 &&
            value <= 5
        )
        .withMessage(
            `${field} must be an integer between 1 and 5`
        );
};

/* ==========================================
   Review Fields
========================================== */

const reviewFields = () => [

    validateRating("rating"),

    validateRating(
        "detailedRatings.productQuality"
    ).optional(),

    validateRating(
        "detailedRatings.communication"
    ).optional(),

    validateRating(
        "detailedRatings.delivery"
    ).optional(),

    validateRating(
        "detailedRatings.paymentExperience"
    ).optional(),

    validateRating(
        "detailedRatings.valueForMoney"
    ).optional(),

    body("title")
        .optional()
        .isString()
        .bail()
        .trim()
        .isLength({ min: 3, max: 150 })
        .withMessage("Invalid review title"),

    body("comment")
        .optional()
        .isString()
        .bail()
        .trim()
        .isLength({ max: 2000 })
        .withMessage(
            "Comment cannot exceed 2000 characters"
        )
];

/* ==========================================
   Create Review
========================================== */

const createReviewValidator = [

    body("order")
        .isString()
        .bail()
        .isMongoId()
        .withMessage("Invalid order ID"),

    body("listing")
        .optional()
        .isString()
        .bail()
        .isMongoId()
        .withMessage("Invalid listing ID"),

    ...reviewFields()
];

/* ==========================================
   Update Review
========================================== */

const updateReviewValidator = [

    validateObjectId("id"),

    ...reviewFields().map(rule => rule.optional())
];

/* ==========================================
   Get Review By ID
========================================== */

const getReviewByIdValidator = [

    validateObjectId("id")
];

/* ==========================================
   Review Filters
========================================== */

const reviewFilters = () => [

    ...paginationValidator,

    ...sortValidator([
        "createdAt",
        "updatedAt",
        "rating"
    ]),

    query("rating")
        .optional()
        .isString()
        .bail()
        .isInt({ min: 1, max: 5 })
        .withMessage("Rating must be between 1 and 5")
        .bail()
        .toInt(),

    query("reviewType")
        .optional()
        .isString()
        .bail()
        .isIn(REVIEW_TYPES)
        .withMessage("Invalid review type")
];

/* ==========================================
   Get Listing Reviews
========================================== */

const getListingReviewsValidator = [

    validateObjectId("listingId"),

    ...reviewFilters()
];

/* ==========================================
   Get User Reviews
========================================== */

const getUserReviewsValidator = [

    validateObjectId("userId"),

    ...reviewFilters()
];

/* ==========================================
   Get My Reviews
========================================== */

const getMyReviewsValidator = [

    ...reviewFilters(),

    query("status")
        .optional()
        .isString()
        .bail()
        .isIn(REVIEW_STATUSES)
        .withMessage("Invalid review status")
];

/* ==========================================
   Respond To Review
========================================== */

const respondToReviewValidator = [

    validateObjectId("id"),

    body("message")
        .isString()
        .bail()
        .trim()
        .isLength({ min: 1, max: 1000 })
        .withMessage(
            "Response must contain 1 to 1000 characters"
        )
];

/* ==========================================
   Upload Review Images
========================================== */

const uploadReviewImagesValidator = [

    validateObjectId("id")
];

/* ==========================================
   Delete Review
========================================== */

const deleteReviewValidator = [

    validateObjectId("id")
];

/* ==========================================
   Moderate Review - Admin
========================================== */

const moderateReviewValidator = [

    validateObjectId("id"),

    body("status")
        .isString()
        .bail()
        .isIn(["published", "hidden", "rejected"])
        .withMessage("Invalid moderation status"),

    body("moderationReason")
        .if((value, { req }) =>
            ["hidden", "rejected"].includes(
                req.body.status
            )
        )
        .isString()
        .bail()
        .trim()
        .isLength({ min: 3, max: 500 })
        .withMessage("Moderation reason is required")
];

/* ==========================================
   Get All Reviews - Admin
========================================== */

const getAllReviewsValidator = [

    ...reviewFilters(),

    query("status")
        .optional()
        .isString()
        .bail()
        .isIn(REVIEW_STATUSES)
        .withMessage("Invalid review status"),

    query("reviewer")
        .optional()
        .isString()
        .bail()
        .isMongoId()
        .withMessage("Invalid reviewer ID"),

    query("reviewee")
        .optional()
        .isString()
        .bail()
        .isMongoId()
        .withMessage("Invalid reviewee ID"),

    query("order")
        .optional()
        .isString()
        .bail()
        .isMongoId()
        .withMessage("Invalid order ID")
];

/* ==========================================
   Exports
========================================== */

module.exports = {
    createReviewValidator,
    updateReviewValidator,
    getReviewByIdValidator,
    getListingReviewsValidator,
    getUserReviewsValidator,
    getMyReviewsValidator,
    respondToReviewValidator,
    uploadReviewImagesValidator,
    deleteReviewValidator,
    moderateReviewValidator,
    getAllReviewsValidator
};