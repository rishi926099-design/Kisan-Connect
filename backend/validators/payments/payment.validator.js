const { body, query } = require("express-validator");

const {
    validateObjectId,
    paginationValidator,
    sortValidator
} = require("../common/common.validator");

/* ==========================================
   Constants
========================================== */

const PAYMENT_METHODS = [
    "upi",
    "card",
    "net_banking",
    "bank_transfer",
    "cod"
];

const PAYMENT_STATUSES = [
    "pending",
    "processing",
    "authorized",
    "paid",
    "failed",
    "cancelled",
    "partially_refunded",
    "refunded"
];

const PAYMENT_GATEWAYS = [
    "razorpay",
    "stripe",
    "cashfree",
    "manual"
];

/* ==========================================
   Create Payment
========================================== */

const createPaymentValidator = [

    body("order")
        .isString()
        .bail()
        .isMongoId()
        .withMessage("Invalid order ID"),

    body("paymentMethod")
        .isString()
        .bail()
        .isIn(PAYMENT_METHODS)
        .withMessage("Invalid payment method"),

    body("idempotencyKey")
        .isString()
        .bail()
        .isUUID()
        .withMessage("Invalid idempotency key")
];

/* ==========================================
   Verify Razorpay Payment
========================================== */

const verifyPaymentValidator = [

    validateObjectId("id"),

    body("razorpay_order_id")
        .isString()
        .bail()
        .matches(/^order_[a-zA-Z0-9]{1,100}$/)
        .withMessage("Invalid Razorpay order ID"),

    body("razorpay_payment_id")
        .isString()
        .bail()
        .matches(/^pay_[a-zA-Z0-9]{1,100}$/)
        .withMessage("Invalid Razorpay payment ID"),

    body("razorpay_signature")
        .isString()
        .bail()
        .matches(/^[a-fA-F0-9]{64}$/)
        .withMessage("Invalid payment signature")
];

/* ==========================================
   Get Payment By ID
========================================== */

const getPaymentByIdValidator = [

    validateObjectId("id")
];

/* ==========================================
   Get Payments By Order
========================================== */

const getOrderPaymentsValidator = [

    validateObjectId("orderId"),

    ...paginationValidator
];

/* ==========================================
   Payment History Filters
========================================== */

const paymentFilters = () => [

    ...paginationValidator,

    ...sortValidator([
        "createdAt",
        "updatedAt",
        "amount",
        "paidAt"
    ]),

    query("status")
        .optional()
        .isString()
        .bail()
        .isIn(PAYMENT_STATUSES)
        .withMessage("Invalid payment status"),

    query("paymentMethod")
        .optional()
        .isString()
        .bail()
        .isIn(PAYMENT_METHODS)
        .withMessage("Invalid payment method"),

    query("paymentGateway")
        .optional()
        .isString()
        .bail()
        .isIn(PAYMENT_GATEWAYS)
        .withMessage("Invalid payment gateway"),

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
   Get Buyer Payments
========================================== */

const getBuyerPaymentsValidator = paymentFilters();

/* ==========================================
   Get Seller Payments
========================================== */

const getSellerPaymentsValidator = paymentFilters();

/* ==========================================
   Request Refund
========================================== */

const requestRefundValidator = [

    validateObjectId("id"),

    body("reason")
        .isString()
        .bail()
        .trim()
        .isLength({ min: 5, max: 500 })
        .withMessage(
            "Refund reason must contain 5 to 500 characters"
        )
];

/* ==========================================
   Process Refund - Admin
========================================== */

const processRefundValidator = [

    validateObjectId("id"),

    body("amount")
        .custom(value =>
            typeof value === "number" &&
            Number.isSafeInteger(value) &&
            value > 0
        )
        .withMessage(
            "Refund amount must be a positive integer in paise"
        ),

    body("reason")
        .isString()
        .bail()
        .trim()
        .isLength({ min: 5, max: 500 })
        .withMessage("Invalid refund reason"),

    body("idempotencyKey")
        .isString()
        .bail()
        .isUUID()
        .withMessage("Invalid refund idempotency key")
];

/* ==========================================
   Get Refund History
========================================== */

const getRefundsValidator = [

    validateObjectId("id")
];

/* ==========================================
   Get All Payments - Admin
========================================== */

const getAllPaymentsValidator = [

    ...paymentFilters(),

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
    createPaymentValidator,
    verifyPaymentValidator,
    getPaymentByIdValidator,
    getOrderPaymentsValidator,
    getBuyerPaymentsValidator,
    getSellerPaymentsValidator,
    requestRefundValidator,
    processRefundValidator,
    getRefundsValidator,
    getAllPaymentsValidator
};