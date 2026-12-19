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

const DELIVERY_METHODS = [
    "self_pickup",
    "seller_delivery",
    "third_party_delivery"
];

const PAYMENT_METHODS = [
    "upi",
    "card",
    "net_banking",
    "bank_transfer",
    "cod"
];

const ORDER_STATUSES = [
    "pending",
    "confirmed",
    "processing",
    "ready_for_pickup",
    "shipped",
    "in_transit",
    "delivered",
    "completed",
    "cancelled",
    "disputed"
];

const PAYMENT_STATUSES = [
    "pending",
    "processing",
    "paid",
    "failed",
    "partially_refunded",
    "refunded"
];

/* ==========================================
   Delivery Address Validation
========================================== */

const deliveryAddressFields = () => [

    body("deliveryAddress.recipientName")
        .isString()
        .bail()
        .trim()
        .isLength({ min: 2, max: 100 })
        .withMessage("Invalid recipient name"),

    validatePhone("deliveryAddress.phone"),

    body("deliveryAddress.addressLine")
        .isString()
        .bail()
        .trim()
        .isLength({ min: 5, max: 300 })
        .withMessage("Invalid delivery address"),

    body("deliveryAddress.city")
        .isString()
        .bail()
        .trim()
        .isLength({ min: 2, max: 100 })
        .withMessage("Invalid city"),

    body("deliveryAddress.district")
        .isString()
        .bail()
        .trim()
        .isLength({ min: 2, max: 100 })
        .withMessage("Invalid district"),

    body("deliveryAddress.state")
        .isString()
        .bail()
        .trim()
        .isLength({ min: 2, max: 100 })
        .withMessage("Invalid state"),

    validatePincode("deliveryAddress.pincode")
];

/* ==========================================
   Common Order Fields
========================================== */

const orderFields = () => [

    body("deliveryMethod")
        .isString()
        .bail()
        .isIn(DELIVERY_METHODS)
        .withMessage("Invalid delivery method"),

    ...deliveryAddressFields().map(rule =>
        rule.if((value, { req }) =>
            req.body.deliveryMethod !== "self_pickup" ||
            req.body.deliveryAddress !== undefined
        )
    ),

    body("paymentMethod")
        .isString()
        .bail()
        .isIn(PAYMENT_METHODS)
        .withMessage("Invalid payment method"),

    body("notes")
        .optional()
        .isString()
        .bail()
        .trim()
        .isLength({ max: 1000 })
        .withMessage("Notes cannot exceed 1000 characters")
];

/* ==========================================
   Create Direct Order
========================================== */

const createOrderValidator = [

    body("items")
        .isArray({ min: 1, max: 20 })
        .withMessage("Order must contain 1 to 20 items")
        .bail()
        .custom(items => {
            const ids = items.map(item =>
                String(item?.listing || "").toLowerCase()
            );

            if (new Set(ids).size !== ids.length) {
                throw new Error(
                    "Duplicate listings are not allowed"
                );
            }

            return true;
        }),

    body("items.*.listing")
        .isString()
        .bail()
        .isMongoId()
        .withMessage("Invalid listing ID"),

    body("items.*.quantity")
        .custom(value =>
            typeof value === "number" &&
            Number.isFinite(value) &&
            value >= 0.001 &&
            /^\d+(\.\d{1,3})?$/.test(String(value)) &&
            Number.isSafeInteger(Math.round(value * 1000))
        )
        .withMessage("Invalid order quantity"),

    ...orderFields()
];

/* ==========================================
   Create Negotiated Order
========================================== */

const createNegotiatedOrderValidator = [

    body("offer")
        .isString()
        .bail()
        .isMongoId()
        .withMessage("Invalid offer ID"),

    ...orderFields()
];

/* ==========================================
   Get Order By ID
========================================== */

const getOrderByIdValidator = [

    validateObjectId("id")
];

/* ==========================================
   Order Filters
========================================== */

const orderFilters = () => [

    ...paginationValidator,

    ...sortValidator([
        "createdAt",
        "updatedAt",
        "totalAmount"
    ]),

    query("orderStatus")
        .optional()
        .isString()
        .bail()
        .isIn(ORDER_STATUSES)
        .withMessage("Invalid order status"),

    query("paymentStatus")
        .optional()
        .isString()
        .bail()
        .isIn(PAYMENT_STATUSES)
        .withMessage("Invalid payment status"),

    query("orderType")
        .optional()
        .isString()
        .bail()
        .isIn(["direct", "negotiated"])
        .withMessage("Invalid order type"),

    query("startDate")
        .optional()
        .isString()
        .bail()
        .isISO8601({ strict: true })
        .withMessage("Invalid start date")
        .bail()
        .toDate(),

    query("endDate")
        .optional()
        .isString()
        .bail()
        .isISO8601({ strict: true })
        .withMessage("Invalid end date")
        .bail()
        .toDate()
        .custom((value, { req }) => {
            if (
                req.query.startDate &&
                new Date(value) < new Date(req.query.startDate)
            ) {
                throw new Error(
                    "End date cannot be before start date"
                );
            }

            return true;
        })
];

/* ==========================================
   Get Buyer Orders
========================================== */

const getBuyerOrdersValidator = orderFilters();

/* ==========================================
   Get Seller Orders
========================================== */

const getSellerOrdersValidator = orderFilters();

/* ==========================================
   Confirm Order
========================================== */

const confirmOrderValidator = [

    validateObjectId("id")
];

/* ==========================================
   Update Order Status
========================================== */

const updateOrderStatusValidator = [

    validateObjectId("id"),

    body("orderStatus")
        .isString()
        .bail()
        .isIn([
            "processing",
            "ready_for_pickup",
            "shipped"
        ])
        .withMessage("Invalid seller order status")
];

/* ==========================================
   Cancel Order
========================================== */

const cancelOrderValidator = [

    validateObjectId("id"),

    body("cancellationReason")
        .isString()
        .bail()
        .trim()
        .isLength({ min: 3, max: 500 })
        .withMessage(
            "Cancellation reason must contain 3 to 500 characters"
        )
];

/* ==========================================
   Complete Order
========================================== */

const completeOrderValidator = [

    validateObjectId("id")
];

/* ==========================================
   Raise Order Dispute
========================================== */

const disputeOrderValidator = [

    validateObjectId("id"),

    body("reason")
        .isString()
        .bail()
        .trim()
        .isLength({ min: 10, max: 1000 })
        .withMessage(
            "Dispute reason must contain 10 to 1000 characters"
        )
];

/* ==========================================
   Get All Orders - Admin
========================================== */

const getAllOrdersValidator = [

    ...orderFilters(),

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
        .withMessage("Invalid seller ID")
];

/* ==========================================
   Exports
========================================== */

module.exports = {
    createOrderValidator,
    createNegotiatedOrderValidator,
    getOrderByIdValidator,
    getBuyerOrdersValidator,
    getSellerOrdersValidator,
    confirmOrderValidator,
    updateOrderStatusValidator,
    cancelOrderValidator,
    completeOrderValidator,
    disputeOrderValidator,
    getAllOrdersValidator
};