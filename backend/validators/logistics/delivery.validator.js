const { body, query } = require("express-validator");

const {
    validateObjectId,
    validatePhone,
    validatePincode,
    paginationValidator,
    sortValidator
} = require("../common/common.validator");

/* ==========================================
   Constants
========================================== */

const DELIVERY_STATUSES = [
    "pending",
    "assigned",
    "ready_for_pickup",
    "picked_up",
    "in_transit",
    "out_for_delivery",
    "delivered",
    "failed",
    "cancelled",
    "returned"
];

const DELIVERY_METHODS = [
    "self_pickup",
    "seller_delivery",
    "third_party_delivery"
];

const VEHICLE_TYPES = [
    "bike",
    "auto",
    "pickup",
    "tractor",
    "mini_truck",
    "truck",
    "other"
];

/* ==========================================
   Create Delivery
========================================== */

const createDeliveryValidator = [

    body("order")
        .isString()
        .bail()
        .isMongoId()
        .withMessage("Invalid order ID"),

    body("pickupAddress.addressLine")
        .isString()
        .bail()
        .trim()
        .isLength({ min: 5, max: 300 })
        .withMessage("Invalid pickup address"),

    body("pickupAddress.district")
        .isString()
        .bail()
        .trim()
        .isLength({ min: 2, max: 100 })
        .withMessage("Invalid pickup district"),

    body("pickupAddress.state")
        .isString()
        .bail()
        .trim()
        .isLength({ min: 2, max: 100 })
        .withMessage("Invalid pickup state"),

    validatePincode("pickupAddress.pincode").optional(),

    body("deliveryInstructions")
        .optional()
        .isString()
        .bail()
        .trim()
        .isLength({ max: 1000 })
        .withMessage("Invalid delivery instructions")
];

/* ==========================================
   Assign Delivery
========================================== */

const assignDeliveryValidator = [

    validateObjectId("id"),

    body("logisticsProvider.name")
        .optional()
        .isString()
        .bail()
        .trim()
        .isLength({ min: 2, max: 150 })
        .withMessage("Invalid logistics provider name"),

    body("logisticsProvider.trackingNumber")
        .optional()
        .isString()
        .bail()
        .trim()
        .isLength({ min: 1, max: 100 })
        .withMessage("Invalid tracking number"),

    body("logisticsProvider.trackingUrl")
        .optional()
        .isString()
        .bail()
        .isLength({ max: 2048 })
        .bail()
        .isURL({
            protocols: ["https"],
            require_protocol: true,
            disallow_auth: true
        })
        .withMessage("Invalid tracking URL"),

    validatePhone(
        "logisticsProvider.contactNumber"
    ).optional(),

    body("driverDetails.name")
        .isString()
        .bail()
        .trim()
        .isLength({ min: 2, max: 100 })
        .withMessage("Invalid driver name"),

    validatePhone("driverDetails.phone"),

    body("driverDetails.vehicleNumber")
        .optional()
        .isString()
        .bail()
        .trim()
        .customSanitizer(value => value.toUpperCase())
        .matches(/^[A-Z0-9 -]{4,20}$/)
        .withMessage("Invalid vehicle number"),

    body("driverDetails.vehicleType")
        .optional()
        .isString()
        .bail()
        .isIn(VEHICLE_TYPES)
        .withMessage("Invalid vehicle type")
];

/* ==========================================
   Update Delivery Schedule
========================================== */

const updateDeliveryScheduleValidator = [

    validateObjectId("id"),

    body("estimatedPickupDate")
        .optional()
        .isString()
        .bail()
        .isISO8601({ strict: true })
        .withMessage("Invalid pickup date")
        .bail()
        .toDate(),

    body("estimatedDeliveryDate")
        .optional()
        .isString()
        .bail()
        .isISO8601({ strict: true })
        .withMessage("Invalid delivery date")
        .bail()
        .toDate()
        .custom((value, { req }) => {
            if (
                req.body.estimatedPickupDate &&
                new Date(value) <
                    new Date(req.body.estimatedPickupDate)
            ) {
                throw new Error(
                    "Delivery date cannot be before pickup date"
                );
            }

            return true;
        })
];

/* ==========================================
   Update Delivery Status
========================================== */

const updateDeliveryStatusValidator = [

    validateObjectId("id"),

    body("status")
        .isString()
        .bail()
        .isIn([
            "ready_for_pickup",
            "picked_up",
            "in_transit",
            "out_for_delivery",
            "failed",
            "returned"
        ])
        .withMessage("Invalid delivery status"),

    body("location")
        .optional()
        .isString()
        .bail()
        .trim()
        .isLength({ min: 1, max: 200 })
        .withMessage("Invalid tracking location"),

    body("remarks")
        .optional()
        .isString()
        .bail()
        .trim()
        .isLength({ max: 500 })
        .withMessage("Remarks cannot exceed 500 characters"),

    body("failureReason")
        .if(body("status").equals("failed"))
        .isString()
        .bail()
        .trim()
        .isLength({ min: 3, max: 500 })
        .withMessage("Delivery failure reason is required")
];

/* ==========================================
   Upload Proof of Delivery
========================================== */

const uploadDeliveryProofValidator = [

    validateObjectId("id"),

    body("receivedBy")
        .isString()
        .bail()
        .trim()
        .isLength({ min: 2, max: 100 })
        .withMessage("Invalid receiver name")
];

/* ==========================================
   Confirm Delivery
========================================== */

const confirmDeliveryValidator = [

    validateObjectId("id")
];

/* ==========================================
   Cancel Delivery
========================================== */

const cancelDeliveryValidator = [

    validateObjectId("id"),

    body("cancellationReason")
        .isString()
        .bail()
        .trim()
        .isLength({ min: 3, max: 500 })
        .withMessage("Invalid cancellation reason")
];

/* ==========================================
   Get Delivery By ID
========================================== */

const getDeliveryByIdValidator = [

    validateObjectId("id")
];

/* ==========================================
   Get Delivery By Order
========================================== */

const getOrderDeliveryValidator = [

    validateObjectId("orderId")
];

/* ==========================================
   Track Delivery
========================================== */

const trackDeliveryValidator = [

    validateObjectId("id")
];

/* ==========================================
   Delivery Filters
========================================== */

const deliveryFilters = () => [

    ...paginationValidator,

    ...sortValidator([
        "createdAt",
        "updatedAt",
        "estimatedDeliveryDate",
        "deliveredAt"
    ]),

    query("status")
        .optional()
        .isString()
        .bail()
        .isIn(DELIVERY_STATUSES)
        .withMessage("Invalid delivery status"),

    query("deliveryMethod")
        .optional()
        .isString()
        .bail()
        .isIn(DELIVERY_METHODS)
        .withMessage("Invalid delivery method")
];

/* ==========================================
   Get Buyer Deliveries
========================================== */

const getBuyerDeliveriesValidator = deliveryFilters();

/* ==========================================
   Get Seller Deliveries
========================================== */

const getSellerDeliveriesValidator = deliveryFilters();

/* ==========================================
   Get All Deliveries - Admin
========================================== */

const getAllDeliveriesValidator = [

    ...deliveryFilters(),

    query("buyer")
        .optional()
        .isString()
        .bail()
        .isMongoId()
        .withMessage("Invalid buyer ID"),

    query("seller")
        .optional()
        .isString()
        .bail()
        .isMongoId()
        .withMessage("Invalid seller ID"),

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
    createDeliveryValidator,
    assignDeliveryValidator,
    updateDeliveryScheduleValidator,
    updateDeliveryStatusValidator,
    uploadDeliveryProofValidator,
    confirmDeliveryValidator,
    cancelDeliveryValidator,
    getDeliveryByIdValidator,
    getOrderDeliveryValidator,
    trackDeliveryValidator,
    getBuyerDeliveriesValidator,
    getSellerDeliveriesValidator,
    getAllDeliveriesValidator
};
