const { body } = require("express-validator");

const {
    validateObjectId
} = require("../common/common.validator");

/* ==========================================
   Upload Listing Images
========================================== */

const uploadListingImagesValidator = [

    validateObjectId("listingId"),

    body("altText")
        .optional()
        .isString()
        .bail()
        .trim()
        .isLength({ max: 200 })
        .withMessage("Alt text cannot exceed 200 characters")
];

/* ==========================================
   Get Listing Images
========================================== */

const getListingImagesValidator = [

    validateObjectId("listingId")
];

/* ==========================================
   Get Image By ID
========================================== */

const getListingImageByIdValidator = [

    validateObjectId("listingId"),

    validateObjectId("imageId")
];

/* ==========================================
   Update Image Details
========================================== */

const updateListingImageValidator = [

    validateObjectId("listingId"),

    validateObjectId("imageId"),

    body("altText")
        .optional()
        .isString()
        .bail()
        .trim()
        .isLength({ max: 200 })
        .withMessage("Alt text cannot exceed 200 characters"),

    body("displayOrder")
        .optional()
        .custom(value =>
            Number.isInteger(value) &&
            value >= 0 &&
            value <= 100
        )
        .withMessage("Display order must be between 0 and 100")
];

/* ==========================================
   Set Primary Image
========================================== */

const setPrimaryImageValidator = [

    validateObjectId("listingId"),

    validateObjectId("imageId")
];

/* ==========================================
   Reorder Listing Images
========================================== */

const reorderListingImagesValidator = [

    validateObjectId("listingId"),

    body("imageIds")
        .isArray({ min: 1, max: 5 })
        .withMessage("Provide between 1 and 5 image IDs")
        .bail()
        .custom(value => {
            const ids = value.map(id =>
                String(id).toLowerCase()
            );

            if (new Set(ids).size !== ids.length) {
                throw new Error(
                    "Duplicate image IDs are not allowed"
                );
            }

            return true;
        }),

    body("imageIds.*")
        .isString()
        .bail()
        .isMongoId()
        .withMessage("Invalid image ID")
];

/* ==========================================
   Delete Listing Image
========================================== */

const deleteListingImageValidator = [

    validateObjectId("listingId"),

    validateObjectId("imageId")
];

/* ==========================================
   Exports
========================================== */

module.exports = {
    uploadListingImagesValidator,
    getListingImagesValidator,
    getListingImageByIdValidator,
    updateListingImageValidator,
    setPrimaryImageValidator,
    reorderListingImagesValidator,
    deleteListingImageValidator
};