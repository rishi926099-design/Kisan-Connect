const mongoose = require("mongoose");
const crypto = require("crypto");
const Razorpay = require("razorpay");

const Payment = require("../../models/payments/payment.model");
const Order = require("../../models/orders/order.model");
const User = require("../../models/auth/user.model");

const ApiError = require("../../utils/ApiError");

const {
    getPagination,
    getPaginationMeta
} = require("../../utils/pagination");

/* ==========================================
   Razorpay Configuration
========================================== */

const getRazorpay = () => {

    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;

    if (!keyId || !keySecret) {

        throw new ApiError(
            503,
            "Payment gateway is not configured"
        );
    }

    return new Razorpay({
        key_id: keyId,
        key_secret: keySecret
    });
};

/* ==========================================
   Validate Object ID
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
   Database Transaction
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
   Initialize Payment
========================================== */

const initializePayment = async (buyerId, orderId) => {

    validateId(orderId);

    const payment = await withTransaction(
        async (session) => {

            await verifyAccount(
                buyerId,
                ["buyer"],
                session
            );

            const order = await Order.findOne({
                _id: orderId,
                buyer: buyerId,
                orderStatus: "pending",
                paymentStatus: {
                    $in: ["pending", "failed"]
                }
            }).session(session);

            if (!order) {

                throw new ApiError(
                    409,
                    "Order is not eligible for payment"
                );
            }

            if (
                !Number.isSafeInteger(order.totalAmount) ||
                order.totalAmount <= 0
            ) {

                throw new ApiError(
                    400,
                    "Invalid payment amount"
                );
            }

            const isCOD = order.paymentMethod === "cod";

            if (
                !isCOD &&
                !["upi", "card", "net_banking"]
                    .includes(order.paymentMethod)
            ) {

                throw new ApiError(
                    400,
                    "Payment method not supported"
                );
            }

            if (!isCOD) {

                getRazorpay();
            }

            const locked = await Order.updateOne(
                {
                    _id: order._id,
                    orderStatus: "pending",
                    paymentStatus: {
                        $in: ["pending", "failed"]
                    }
                },
                {
                    $set: {
                        paymentStatus: "processing"
                    }
                },
                { session }
            );

            if (!locked.modifiedCount) {

                throw new ApiError(
                    409,
                    "Payment already in progress"
                );
            }

            const existingPayment = await Payment.exists({
                order: order._id,
                status: {
                    $in: [
                        "pending",
                        "processing",
                        "authorized",
                        "paid",
                        "partially_refunded",
                        "refunded"
                    ]
                }
            }).session(session);

            if (existingPayment) {

                throw new ApiError(
                    409,
                    "Payment already exists"
                );
            }

            const [createdPayment] = await Payment.create(
                [{
                    order: order._id,
                    buyer: order.buyer,
                    seller: order.seller,
                    amount: order.totalAmount,
                    currency: "INR",
                    paymentMethod: order.paymentMethod,
                    paymentGateway: isCOD
                        ? "manual"
                        : "razorpay",
                    status: isCOD
                        ? "pending"
                        : "processing",
                    isVerified: false
                }],
                { session }
            );

            if (isCOD) {

                await Order.updateOne(
                    { _id: order._id },
                    {
                        $set: {
                            paymentStatus: "pending"
                        }
                    },
                    { session }
                );
            }

            return createdPayment;
        }
    );

    if (payment.paymentMethod === "cod") {

        return {
            payment,
            message: "COD payment initialized"
        };
    }

    /* ======================================
       Create Razorpay Gateway Order
    ====================================== */

    try {

        const razorpay = getRazorpay();

        const gatewayOrder = await razorpay.orders.create({
            amount: payment.amount,
            currency: "INR",
            receipt: String(payment._id),
            notes: {
                orderId: String(payment.order),
                paymentId: String(payment._id)
            }
        });

        const updatedPayment =
            await Payment.findOneAndUpdate(
                {
                    _id: payment._id,
                    status: "processing"
                },
                {
                    $set: {
                        gatewayOrderId: gatewayOrder.id
                    }
                },
                {
                    new: true,
                    runValidators: true
                }
            );

        if (!updatedPayment) {

            throw new Error("Payment record changed");
        }

        return {
            paymentId: updatedPayment._id,
            gatewayOrderId: gatewayOrder.id,
            amount: updatedPayment.amount,
            currency: "INR",
            keyId: process.env.RAZORPAY_KEY_ID
        };

    } catch (error) {

        console.error(
            "Gateway initialization requires review:",
            payment._id.toString()
        );

        // Do not unlock or retry automatically.
        // The gateway order may already exist.

        throw new ApiError(
            503,
            "Payment initialization requires reconciliation"
        );
    }
};

/* ==========================================
   Verify Razorpay Signature
========================================== */

const verifySignature = (
    gatewayOrderId,
    gatewayPaymentId,
    signature
) => {

    const secret = process.env.RAZORPAY_KEY_SECRET;

    if (!secret) {

        throw new ApiError(
            503,
            "Payment gateway not configured"
        );
    }

    if (
        typeof gatewayPaymentId !== "string" ||
        !/^pay_[a-zA-Z0-9]+$/.test(gatewayPaymentId) ||
        typeof signature !== "string" ||
        !/^[a-fA-F0-9]{64}$/.test(signature)
    ) {

        return false;
    }

    const expected = crypto
        .createHmac("sha256", secret)
        .update(
            `${gatewayOrderId}|${gatewayPaymentId}`
        )
        .digest("hex");

    return crypto.timingSafeEqual(
        Buffer.from(expected, "hex"),
        Buffer.from(signature, "hex")
    );
};

/* ==========================================
   Verify Online Payment
========================================== */

const verifyPayment = async (
    buyerId,
    paymentId,
    data
) => {

    await verifyAccount(buyerId, ["buyer"]);

    validateId(paymentId);

    const payment = await Payment.findOne({
        _id: paymentId,
        buyer: buyerId,
        paymentGateway: "razorpay"
    });

    if (!payment || !payment.gatewayOrderId) {

        throw new ApiError(404, "Payment not found");
    }

    const gatewayPaymentId = data.razorpay_payment_id;

    if (
        data.razorpay_order_id !== payment.gatewayOrderId ||
        !verifySignature(
            payment.gatewayOrderId,
            gatewayPaymentId,
            data.razorpay_signature
        )
    ) {

        throw new ApiError(
            400,
            "Invalid payment signature"
        );
    }

    if (
        payment.status === "paid" &&
        payment.isVerified &&
        payment.gatewayPaymentId === gatewayPaymentId
    ) {

        return payment;
    }

    const razorpay = getRazorpay();

    let gatewayPayment;

    try {

        gatewayPayment = await razorpay.payments.fetch(
            gatewayPaymentId
        );

    } catch {

        throw new ApiError(
            503,
            "Payment verification unavailable"
        );
    }

    if (
        gatewayPayment.id !== gatewayPaymentId ||
        gatewayPayment.order_id !== payment.gatewayOrderId ||
        gatewayPayment.amount !== payment.amount ||
        gatewayPayment.currency !== "INR" ||
        gatewayPayment.status !== "captured" ||
        Number(gatewayPayment.amount_refunded || 0) !== 0
    ) {

        throw new ApiError(
            409,
            "Payment has not been captured correctly"
        );
    }

    return withTransaction(async (session) => {

        await verifyAccount(
            buyerId,
            ["buyer"],
            session
        );

        const currentPayment = await Payment.findById(
            paymentId
        ).session(session);

        if (
            currentPayment?.status === "paid" &&
            currentPayment.isVerified &&
            currentPayment.gatewayPaymentId === gatewayPaymentId
        ) {

            return currentPayment;
        }

        const updatedPayment =
            await Payment.findOneAndUpdate(
                {
                    _id: paymentId,
                    buyer: buyerId,
                    gatewayOrderId: payment.gatewayOrderId,
                    status: {
                        $in: ["processing", "authorized"]
                    },
                    isVerified: false
                },
                {
                    $set: {
                        gatewayPaymentId,
                        transactionId: gatewayPaymentId,
                        status: "paid",
                        isVerified: true,
                        verifiedAt: new Date(),
                        paidAt: new Date()
                    }
                },
                {
                    new: true,
                    runValidators: true,
                    session
                }
            );

        if (!updatedPayment) {

            throw new ApiError(
                409,
                "Payment status has changed"
            );
        }

        const orderUpdate = await Order.updateOne(
            {
                _id: updatedPayment.order,
                buyer: buyerId,
                totalAmount: updatedPayment.amount,
                orderStatus: "pending",
                paymentStatus: "processing"
            },
            {
                $set: {
                    paymentStatus: "paid"
                }
            },
            { session }
        );

        if (!orderUpdate.modifiedCount) {

            throw new ApiError(
                409,
                "Order payment status requires review"
            );
        }

        return updatedPayment;
    });
};

/* ==========================================
   Confirm Cash Payment
   Trusted Admin Only
========================================== */

const confirmCODPayment = async (
    adminId,
    paymentId
) => {

    validateId(paymentId);

    return withTransaction(async (session) => {

        await verifyAccount(
            adminId,
            ["admin"],
            session
        );

        const payment = await Payment.findOne({
            _id: paymentId,
            paymentMethod: "cod",
            paymentGateway: "manual",
            status: "pending"
        }).session(session);

        if (!payment) {

            throw new ApiError(
                404,
                "Pending COD payment not found"
            );
        }

        const order = await Order.findOneAndUpdate(
            {
                _id: payment.order,
                buyer: payment.buyer,
                seller: payment.seller,
                totalAmount: payment.amount,
                paymentMethod: "cod",
                paymentStatus: "pending",
                orderStatus: {
                    $in: ["ready_for_pickup", "delivered"]
                }
            },
            {
                $set: {
                    paymentStatus: "paid"
                }
            },
            {
                new: true,
                session,
                runValidators: true
            }
        );

        if (!order) {

            throw new ApiError(
                409,
                "Order is not eligible for COD confirmation"
            );
        }

        payment.status = "paid";
        payment.isVerified = true;
        payment.verifiedAt = new Date();
        payment.paidAt = new Date();

        await payment.save({ session });

        return payment;
    });
};

/* ==========================================
   Get Payment Details
========================================== */

const getPaymentById = async (
    userId,
    paymentId
) => {

    validateId(paymentId);

    const user = await verifyAccount(
        userId,
        ["buyer", "farmer", "fpo", "admin"]
    );

    const filter = { _id: paymentId };

    if (user.role !== "admin") {

        filter.$or = [
            { buyer: userId },
            { seller: userId }
        ];
    }

    const payment = await Payment.findOne(filter)
        .select("-idempotencyKey")
        .populate(
            "order",
            "orderNumber orderStatus paymentStatus totalAmount"
        );

    if (!payment) {

        throw new ApiError(404, "Payment not found");
    }

    return payment;
};

/* ==========================================
   Get My Payments
========================================== */

const getMyPayments = async (
    userId,
    query = {}
) => {

    const user = await verifyAccount(
        userId,
        ["buyer", "farmer", "fpo"]
    );

    const { page, limit, skip } = getPagination(query);

    const filter = user.role === "buyer"
        ? { buyer: userId }
        : { seller: userId };

    const statuses = [
        "pending",
        "processing",
        "authorized",
        "paid",
        "failed",
        "cancelled",
        "partially_refunded",
        "refunded"
    ];

    if (query.status !== undefined) {

        if (!statuses.includes(query.status)) {

            throw new ApiError(
                400,
                "Invalid payment status"
            );
        }

        filter.status = query.status;
    }

    const [payments, total] = await Promise.all([

        Payment.find(filter)
            .select("-idempotencyKey")
            .populate(
                "order",
                "orderNumber orderStatus paymentStatus"
            )
            .sort({ createdAt: -1, _id: -1 })
            .skip(skip)
            .limit(limit)
            .lean(),

        Payment.countDocuments(filter)
    ]);

    return {
        payments,
        pagination: getPaginationMeta(
            total,
            page,
            limit
        )
    };
};

/* ==========================================
   Get Order Payments
========================================== */

const getOrderPayments = async (
    userId,
    orderId
) => {

    validateId(orderId);

    const user = await verifyAccount(
        userId,
        ["buyer", "farmer", "fpo", "admin"]
    );

    const filter = { _id: orderId };

    if (user.role !== "admin") {

        filter.$or = [
            { buyer: userId },
            { seller: userId }
        ];
    }

    const order = await Order.exists(filter);

    if (!order) {

        throw new ApiError(404, "Order not found");
    }

    return Payment.find({
        order: orderId
    })
        .select("-idempotencyKey")
        .sort({ createdAt: -1 })
        .lean();
};

/* ==========================================
   Exports
========================================== */

module.exports = {

    initializePayment,

    verifyPayment,

    confirmCODPayment,

    getPaymentById,

    getMyPayments,

    getOrderPayments
};
