const { body, query } = require("express-validator");

const {
    validateObjectId,
    validateBoolean,
    paginationValidator,
    searchValidator,
    sortValidator
} = require("../common/common.validator");

/* ==========================================
   Category Fields Validation
========================================== */

const categoryFields = () => [

    body("name")
        .isString()
        .bail()
        .trim()
        .isLength({ min: 2, max: 100 })
        .withMessage("Category name must contain 2 to 100 characters"),

    body("slug")
        .optional()
        .isString()
        .bail()
        .trim()
        .customSanitizer(value => value.toLowerCase())
        .isLength({ min: 1, max: 150 })
        .bail()
        .matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
        .withMessage("Invalid category slug"),

    body("description")
        .optional()
        .isString()
        .bail()
        .trim()
        .isLength({ max: 1000 })
        .withMessage("Description cannot exceed 1000 characters"),

    body("parentCategory")
        .optional({ values: "null" })
        .isString()
        .bail()
        .isMongoId()
        .withMessage("Invalid parent category ID"),

    body("image")
        .optional({ values: "null" })
        .isString()
        .bail()
        .isLength({ max: 2048 })
        .bail()
        .isURL({
            protocols: ["https"],
            require_protocol: true
        })
        .withMessage("Invalid category image URL"),

    body("icon")
        .optional({ values: "null" })
        .isString()
        .bail()
        .trim()
        .isLength({ max: 100 })
        .withMessage("Invalid category icon"),

    validateBoolean("isActive").optional(),

    validateBoolean("isFeatured").optional(),

    body("displayOrder")
        .optional()
        .isInt({ min: 0, max: 10000 })
        .withMessage("Invalid display order")
        .toInt()
];

/* ==========================================
   Create Category
========================================== */

const createCategoryValidator = categoryFields();

/* ==========================================
   Update Category
========================================== */

const updateCategoryValidator = [

    validateObjectId("id"),

    ...categoryFields().map(rule => rule.optional()),

    body("parentCategory")
        .optional({ values: "null" })
        .custom((value, { req }) => {
            if (
                typeof value === "string" &&
                value.toLowerCase() ===
                    String(req.params.id).toLowerCase()
            ) {
                throw new Error(
                    "Category cannot be its own parent"
                );
            }

            return true;
        })
];

/* ==========================================
   Get Category By ID
========================================== */

const getCategoryByIdValidator = [

    validateObjectId("id")
];

/* ==========================================
   Get Category By Slug
========================================== */

const getCategoryBySlugValidator = [

    require("express-validator")
        .param("slug")
        .isString()
        .bail()
        .trim()
        .isLength({ min: 1, max: 150 })
        .bail()
        .matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
        .withMessage("Invalid category slug")
];

/* ==========================================
   Get Categories and Filters
========================================== */

const getCategoriesValidator = [

    ...paginationValidator,

    ...searchValidator,

    ...sortValidator([
        "name",
        "displayOrder",
        "createdAt",
        "updatedAt"
    ]),

    query("parentCategory")
        .optional()
        .isString()
        .bail()
        .isMongoId()
        .withMessage("Invalid parent category ID"),

    query("isActive")
        .optional()
        .isIn(["true", "false"])
        .withMessage("Invalid active status")
        .toBoolean(true),

    query("isFeatured")
        .optional()
        .isIn(["true", "false"])
        .withMessage("Invalid featured status")
        .toBoolean(true)
];

/* ==========================================
   Update Category Status
========================================== */

const updateCategoryStatusValidator = [

    validateObjectId("id"),

    validateBoolean("isActive")
];

/* ==========================================
   Update Featured Status
========================================== */

const updateFeaturedCategoryValidator = [

    validateObjectId("id"),

    validateBoolean("isFeatured")
];

/* ==========================================
   Delete Category
========================================== */

const deleteCategoryValidator = [

    validateObjectId("id")
];

/* ==========================================
   Exports
========================================== */

module.exports = {
    createCategoryValidator,
    updateCategoryValidator,
    getCategoryByIdValidator,
    getCategoryBySlugValidator,
    getCategoriesValidator,
    updateCategoryStatusValidator,
    updateFeaturedCategoryValidator,
    deleteCategoryValidator
};
