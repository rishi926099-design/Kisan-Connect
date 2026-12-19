const { body, query } = require("express-validator");

const {
    validateObjectId,
    validatePhone,
    validateEmail,
    validatePincode,
    paginationValidator,
    searchValidator,
    sortValidator
} = require("../common/common.validator");

/* ==========================================
   Organization Types
========================================== */

const ORGANIZATION_TYPES = [
    "producer_company",
    "cooperative_society",
    "other"
];

/* ==========================================
   FPO Profile Fields
========================================== */

const fpoProfileFields = () => [

    body("organizationName")
        .isString()
        .bail()
        .trim()
        .isLength({ min: 3, max: 150 })
        .withMessage("Invalid organization name"),

    body("registrationNumber")
        .isString()
        .bail()
        .trim()
        .customSanitizer(value => value.toUpperCase())
        .isLength({ min: 3, max: 100 })
        .withMessage("Invalid registration number"),

    body("registrationDate")
        .optional()
        .isString()
        .bail()
        .isISO8601({ strict: true })
        .withMessage("Invalid registration date")
        .bail()
        .custom(value => new Date(value) <= new Date())
        .withMessage("Registration date cannot be in the future")
        .toDate(),

    body("organizationType")
        .isString()
        .bail()
        .isIn(ORGANIZATION_TYPES)
        .withMessage("Invalid organization type"),

    body("description")
        .optional()
        .isString()
        .bail()
        .trim()
        .isLength({ max: 2000 })
        .withMessage("Description cannot exceed 2000 characters"),

    body("gstNumber")
        .optional()
        .isString()
        .bail()
        .trim()
        .customSanitizer(value => value.toUpperCase())
        .matches(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/)
        .withMessage("Invalid GST number"),

    /* Contact Person */

    body("contactPerson.name")
        .isString()
        .bail()
        .trim()
        .isLength({ min: 2, max: 100 })
        .withMessage("Invalid contact person name"),

    body("contactPerson.designation")
        .optional()
        .isString()
        .bail()
        .trim()
        .isLength({ max: 100 })
        .withMessage("Invalid designation"),

    validatePhone("contactPerson.phone").optional(),

    validateEmail("contactPerson.email").optional(),

    /* Address */

    body("address.village")
        .optional()
        .isString()
        .bail()
        .trim()
        .isLength({ max: 100 })
        .withMessage("Invalid village name"),

    body("address.district")
        .isString()
        .bail()
        .trim()
        .isLength({ min: 2, max: 100 })
        .withMessage("Invalid district"),

    body("address.state")
        .isString()
        .bail()
        .trim()
        .isLength({ min: 2, max: 100 })
        .withMessage("Invalid state"),

    validatePincode("address.pincode"),

    /* Major Crops */

    body("majorCrops")
        .optional()
        .isArray({ max: 100 })
        .withMessage("Maximum 100 crops are allowed"),

    body("majorCrops.*")
        .isString()
        .bail()
        .trim()
        .isLength({ min: 1, max: 100 })
        .withMessage("Invalid crop name"),

    /* Storage Capacity */

    body("storageCapacity.quantity")
        .optional()
        .isFloat({ min: 0 })
        .withMessage("Storage capacity cannot be negative")
        .toFloat(),

    body("storageCapacity.unit")
        .optional()
        .isString()
        .bail()
        .isIn(["kg", "quintal", "tonne"])
        .withMessage("Invalid storage capacity unit")
];

/* ==========================================
   Create FPO Profile
========================================== */

const createFpoValidator = fpoProfileFields();

/* ==========================================
   Update FPO Profile
========================================== */

const updateFpoValidator = [

    ...fpoProfileFields().map(rule => rule.optional())
];

/* ==========================================
   Get FPO By ID
========================================== */

const getFpoByIdValidator = [

    validateObjectId("id")
];

/* ==========================================
   Add Farmer Member
========================================== */

const addMemberValidator = [

    validateObjectId("id"),

    body("farmerId")
        .isString()
        .bail()
        .isMongoId()
        .withMessage("Invalid farmer ID")
];

/* ==========================================
   Remove Farmer Member
========================================== */

const removeMemberValidator = [

    validateObjectId("id"),

    validateObjectId("farmerId")
];

/* ==========================================
   Get FPO Members
========================================== */

const getMembersValidator = [

    validateObjectId("id"),

    ...paginationValidator,

    ...searchValidator
];

/* ==========================================
   Get FPOs and Filters
========================================== */

const getFposValidator = [

    ...paginationValidator,

    ...searchValidator,

    ...sortValidator([
        "createdAt",
        "updatedAt",
        "organizationName",
        "trustScore",
        "averageRating"
    ]),

    query("organizationType")
        .optional()
        .isString()
        .bail()
        .isIn(ORGANIZATION_TYPES)
        .withMessage("Invalid organization type"),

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
    createFpoValidator,
    updateFpoValidator,
    getFpoByIdValidator,
    addMemberValidator,
    removeMemberValidator,
    getMembersValidator,
    getFposValidator
};
