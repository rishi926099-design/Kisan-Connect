const mongoose = require("mongoose");
const crypto = require("crypto");
const Razorpay = require("razorpay");

const Payment = require("../../models/payments/payment.model");
const Order = require("../../models/orders/order.model");
const User = require("../../models/auth/user.model");

const ApiError = require("../../utils/ApiError");

/* ==========================================
   Razorpay Configuration
========================================== */

const getRazorpay = () => {

    if (
        !process.env.RAZORPAY_KEY_ID ||
        !process.env.RAZORPAY_KEY_SECRET
    ) {
        throw new ApiError(
            503,
            "Payment gateway not configured"
        );
    }

    return new Razorpay({
        key_id: process.env.RAZORPAY_KEY_ID,
        key_secret: process.env.RAZORPAY_KEY_SECRET
    });
};

/* ==========================================
   Validate ID
========================================== */

const validateId = (id) => {

    if (!mongoose.isObjectIdOrHexString(id)) {
        throw new ApiError(400, "Invalid ID");
    }
};

/* ==========================================
   Verify Account
========================================== */

const verifyAccount = async (
    userId,
    roles,
    session = null
) => {

    validateId(userId);

    const user = await User.findOne({
        _id: userId,
        role: { $in: roles },
        isActive: true,
        isBlocked: false,
        deletedAt: null
    }).session(session);

    if (!user) {
        throw new ApiError(403, "Access denied");
    }

    return user;
};

/* ==========================================
   Transaction Helper
========================================== */

const withTransaction = async (operation) => {

    const session = await mongoose.startSession();

    try {

        let result;

        await session.withTransaction(async () => {

            result = await operation(session);
        });

        return result;

    } finally {

        await session.endSession();
    }
};

/* ==========================================
   Calculate Refundable Amount
========================================== */

const calculateRefundableAmount = (payment) => {

    const reservedAmount = payment.refunds
        .filter(refund =>
            ["pending", "processing"]
                .includes(refund.status)
        )
        .reduce(
            (total, refund) => total + refund.amount,
            0
        );

    return Math.max(
        0,
        payment.amount -
        payment.refundedAmount -
        reservedAmount
    );
};

/* ==========================================
   Validate Refund Amount
========================================== */

const validateRefundAmount = (amount) => {

    if (
        !Number.isSafeInteger(amount) ||
        amount <= 0
    ) {

        throw new ApiError(
            400,
            "Refund amount must be positive integer paise"
        );
    }
};

/* ==========================================
   Request Refund - Admin Only
========================================== */

const requestRefund = async (
    adminId,
    paymentId,
    data
) => {

    validateId(paymentId);

    validateRefundAmount(data.amount);

    if (
        typeof data.reason !== "string" ||
        !data.reason.trim() ||
        data.reason.length > 500
    ) {

        throw new ApiError(
            400,
            "Valid refund reason required"
        );
    }

    const refundId = crypto.randomUUID();

    return withTransaction(async (session) => {

        await verifyAccount(
            adminId,
            ["admin"],
            session
        );

        const payment = await Payment.findOne({
            _id: paymentId,
            status: {
                $in: ["paid", "partially_refunded"]
            },
            isVerified: true
        }).session(session);

        if (!payment) {

            throw new ApiError(
                404,
                "Refundable payment not found"
            );
        }

        if (
            payment.paymentGateway !== "razorpay" ||
            !payment.gatewayPaymentId
        ) {

            throw new ApiError(
                400,
                "Only verified Razorpay refunds supported"
            );
        }

        const order = await Order.findOne({
            _id: payment.order,
            buyer: payment.buyer,
            seller: payment.seller,
            totalAmount: payment.amount,
            orderStatus: {
                $in: ["cancelled", "disputed"]
            },
            paymentStatus: {
                $in: ["paid", "partially_refunded"]
            }
        }).session(session);

        if (!order) {

            throw new ApiError(
                409,
                "Order requires cancellation or dispute approval"
            );
        }

        const refundableAmount =
            calculateRefundableAmount(payment);

        if (data.amount > refundableAmount) {

            throw new ApiError(
                400,
                "Refund exceeds available refundable amount"
            );
        }

        payment.refunds.push({
            refundId,
            amount: data.amount,
            reason: data.reason.trim(),
            status: "pending",
            requestedAt: new Date()
        });

        await payment.save({ session });

        return {
            paymentId: payment._id,
            refundId,
            amount: data.amount,
            status: "pending"
        };
    });
};

/* ==========================================
   Apply Verified Gateway Refund
   Internal Helper
========================================== */

const applyGatewayRefund = async (
    paymentId,
    refundId,
    gatewayRefund
) => {

    return withTransaction(async (session) => {

        const payment = await Payment.findById(
            paymentId
        ).session(session);

        if (!payment) {

            throw new ApiError(
                404,
                "Payment not found"
            );
        }

        const refund = payment.refunds.find(
            item => item.refundId === refundId
        );

        if (!refund) {

            throw new ApiError(
                404,
                "Refund not found"
            );
        }

        if (
            gatewayRefund.payment_id !==
                payment.gatewayPaymentId ||
            gatewayRefund.amount !== refund.amount ||
            gatewayRefund.currency !== "INR" ||
            gatewayRefund.notes?.refundId !== refundId ||
            gatewayRefund.notes?.paymentId !==
                String(payment._id)
        ) {

            throw new ApiError(
                409,
                "Gateway refund details mismatch"
            );
        }

        if (
            refund.gatewayRefundId &&
            refund.gatewayRefundId !== gatewayRefund.id
        ) {

            throw new ApiError(
                409,
                "Gateway refund ID mismatch"
            );
        }

        const duplicate = await Payment.exists({
            _id: { $ne: payment._id },
            "refunds.gatewayRefundId": gatewayRefund.id
        }).session(session);

        if (
            duplicate ||
            payment.refunds.some(item =>
                item.refundId !== refundId &&
                item.gatewayRefundId === gatewayRefund.id
            )
        ) {

            throw new ApiError(
                409,
                "Gateway refund already recorded"
            );
        }

        if (refund.status === "completed") {

            return {
                refundId,
                status: "completed",
                refundedAmount: payment.refundedAmount
            };
        }

        refund.gatewayRefundId = gatewayRefund.id;

        if (gatewayRefund.status === "processed") {

            refund.status = "completed";
            refund.completedAt = new Date();

        } else if (gatewayRefund.status === "failed") {

            refund.status = "failed";

        } else {

            refund.status = "processing";
        }

        payment.refundedAmount = payment.refunds
            .filter(item => item.status === "completed")
            .reduce(
                (total, item) => total + item.amount,
                0
            );

        if (payment.refundedAmount > payment.amount) {

            throw new ApiError(
                409,
                "Refund amount exceeds original payment"
            );
        }

        if (payment.refundedAmount === payment.amount) {

            payment.status = "refunded";

        } else if (payment.refundedAmount > 0) {

            payment.status = "partially_refunded";

        } else {

            payment.status = "paid";
        }

        await payment.save({ session });

        const orderUpdate = await Order.updateOne(
            {
                _id: payment.order,
                totalAmount: payment.amount,
                paymentStatus: {
                    $in: [
                        "paid",
                        "partially_refunded",
                        "refunded"
                    ]
                }
            },
            {
                $set: {
                    paymentStatus: payment.status
                }
            },
            {
                session,
                runValidators: true
            }
        );

        if (!orderUpdate.matchedCount) {

            throw new ApiError(
                409,
                "Order refund status requires review"
            );
        }

        return {
            refundId,
            gatewayRefundId: refund.gatewayRefundId,
            amount: refund.amount,
            status: refund.status,
            refundedAmount: payment.refundedAmount,
            paymentStatus: payment.status
        };
    });
};

/* ==========================================
   Process Refund - Admin Only
========================================== */

const processRefund = async (
    adminId,
    paymentId,
    refundId
) => {

    await verifyAccount(adminId, ["admin"]);

    validateId(paymentId);

    const razorpay = getRazorpay();

    const payment = await Payment.findOneAndUpdate(
        {
            _id: paymentId,
            paymentGateway: "razorpay",
            isVerified: true,
            status: {
                $in: ["paid", "partially_refunded"]
            },
            refunds: {
                $elemMatch: {
                    refundId,
                    status: "pending"
                }
            }
        },
        {
            $set: {
                "refunds.$.status": "processing"
            }
        },
        {
            new: true,
            runValidators: true
        }
    );

    if (!payment) {

        throw new ApiError(
            409,
            "Refund is not pending or already processed"
        );
    }

    const refund = payment.refunds.find(
        item => item.refundId === refundId
    );

    let gatewayRefund;

    try {

        gatewayRefund = await razorpay.payments.refund(
            payment.gatewayPaymentId,
            {
                amount: refund.amount,
                speed: "normal",
                receipt: refundId,
                notes: {
                    refundId,
                    paymentId: String(payment._id)
                }
            }
        );

    } catch (error) {

        console.error(
            "Refund requires reconciliation:",
            refundId
        );

        // Never retry automatically.
        // Gateway may have accepted the refund.

        throw new ApiError(
            503,
            "Refund requires gateway reconciliation"
        );
    }

    return applyGatewayRefund(
        paymentId,
        refundId,
        gatewayRefund
    );
};

/* ==========================================
   Reconcile Refund - Admin Only
========================================== */

const reconcileRefund = async (
    adminId,
    paymentId,
    refundId,
    gatewayRefundId
) => {

    await verifyAccount(adminId, ["admin"]);

    validateId(paymentId);

    const payment = await Payment.findById(
        paymentId
    );

    if (!payment) {

        throw new ApiError(
            404,
            "Payment not found"
        );
    }

    const refund = payment.refunds.find(
        item => item.refundId === refundId
    );

    if (
        !refund ||
        !["processing", "completed", "failed"]
            .includes(refund.status)
    ) {

        throw new ApiError(
            409,
            "Refund is not eligible for reconciliation"
        );
    }

    const reference =
        refund.gatewayRefundId || gatewayRefundId;

    if (
        typeof reference !== "string" ||
        !/^rfnd_[a-zA-Z0-9]+$/.test(reference)
    ) {

        throw new ApiError(
            400,
            "Valid gateway refund ID required"
        );
    }

    const razorpay = getRazorpay();

    let gatewayRefund;

    try {

        gatewayRefund = await razorpay.refunds.fetch(
            reference
        );

    } catch {

        throw new ApiError(
            503,
            "Unable to fetch gateway refund"
        );
    }

    return applyGatewayRefund(
        paymentId,
        refundId,
        gatewayRefund
    );
};

/* ==========================================
   Verify Payment Access
========================================== */

const verifyPaymentAccess = async (
    userId,
    paymentId
) => {

    validateId(paymentId);

    const user = await verifyAccount(
        userId,
        ["buyer", "farmer", "fpo", "admin"]
    );

    const filter = {
        _id: paymentId
    };

    if (user.role !== "admin") {

        filter.$or = [
            { buyer: userId },
            { seller: userId }
        ];
    }

    const payment = await Payment.findOne(filter);

    if (!payment) {

        throw new ApiError(
            404,
            "Payment not found"
        );
    }

    return payment;
};

/* ==========================================
   Get Refund History
========================================== */

const getRefundHistory = async (
    userId,
    paymentId
) => {

    const payment = await verifyPaymentAccess(
        userId,
        paymentId
    );

    return {

        paymentId: payment._id,

        originalAmount: payment.amount,

        refundedAmount: payment.refundedAmount,

        refundableAmount:
            calculateRefundableAmount(payment),

        currency: "INR",

        totalRefunds: payment.refunds.length,

        refunds: payment.refunds
    };
};

/* ==========================================
   Get Refund Details
========================================== */

const getRefundById = async (
    userId,
    paymentId,
    refundId
) => {

    const payment = await verifyPaymentAccess(
        userId,
        paymentId
    );

    const refund = payment.refunds.find(
        item => item.refundId === refundId
    );

    if (!refund) {

        throw new ApiError(
            404,
            "Refund not found"
        );
    }

    return refund;
};

/* ==========================================
   Get Refund Summary
========================================== */

const getRefundSummary = async (
    userId,
    paymentId
) => {

    const payment = await verifyPaymentAccess(
        userId,
        paymentId
    );

    const summary = {
        pending: 0,
        processing: 0,
        completed: 0,
        failed: 0
    };

    for (const refund of payment.refunds) {

        if (Object.hasOwn(summary, refund.status)) {

            summary[refund.status]++;
        }
    }

    return {

        paymentId: payment._id,

        originalAmount: payment.amount,

        refundedAmount: payment.refundedAmount,

        refundableAmount:
            calculateRefundableAmount(payment),

        netPaidAmount:
            payment.amount - payment.refundedAmount,

        totalRefunds: payment.refunds.length,

        summary,

        currency: "INR"
    };
};

/* ==========================================
   Exports
========================================== */

module.exports = {

    requestRefund,

    processRefund,

    reconcileRefund,

    getRefundHistory,

    getRefundById,

    getRefundSummary
};
