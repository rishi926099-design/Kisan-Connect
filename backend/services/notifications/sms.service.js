const twilio = require("twilio");

const ApiError = require("../../utils/ApiError");

/* ==========================================
   SMS Configuration
========================================== */

const getSMSMode = () => {

    const mode = process.env.SMS_MODE || "disabled";

    if (!["disabled", "mock", "live"].includes(mode)) {

        throw new ApiError(
            503,
            "Invalid SMS configuration"
        );
    }

    return mode;
};

/* ==========================================
   Initialize Twilio Client
========================================== */

const getTwilioClient = () => {

    const accountSid =
        process.env.TWILIO_ACCOUNT_SID;

    const authToken =
        process.env.TWILIO_AUTH_TOKEN;

    if (!accountSid || !authToken) {

        throw new ApiError(
            503,
            "SMS provider not configured"
        );
    }

    return twilio(accountSid, authToken, {
        autoRetry: false,
        timeout: 10000
    });
};

/* ==========================================
   Normalize Indian Mobile Number
========================================== */

const normalizePhoneNumber = (phone) => {

    if (typeof phone !== "string") {

        throw new ApiError(
            400,
            "Invalid mobile number"
        );
    }

    let number = phone.trim()
        .replace(/[\s()-]/g, "");

    if (/^[6-9]\d{9}$/.test(number)) {

        number = `+91${number}`;

    } else if (/^91[6-9]\d{9}$/.test(number)) {

        number = `+${number}`;
    }

    if (!/^\+91[6-9]\d{9}$/.test(number)) {

        throw new ApiError(
            400,
            "Valid Indian mobile number required"
        );
    }

    return number;
};

/* ==========================================
   Mask Phone Number
========================================== */

const maskPhoneNumber = (phone) => {

    const number = normalizePhoneNumber(phone);

    return `${number.slice(0, 3)}******${number.slice(-4)}`;
};

/* ==========================================
   Validate SMS Message
========================================== */

const validateMessage = (message) => {

    if (
        typeof message !== "string" ||
        !message.trim() ||
        message.length > 480
    ) {

        throw new ApiError(
            400,
            "SMS message must contain 1 to 480 characters"
        );
    }

    return message.trim();
};

/* ==========================================
   Send SMS
   Internal Service Only
========================================== */

const sendSMS = async (phone, message) => {

    const to = normalizePhoneNumber(phone);

    const body = validateMessage(message);

    const mode = getSMSMode();

    if (mode === "disabled") {

        throw new ApiError(
            503,
            "SMS service is disabled"
        );
    }

    /* ======================================
       Mock Mode - Development Only
    ====================================== */

    if (mode === "mock") {

        if (process.env.NODE_ENV === "production") {

            throw new ApiError(
                503,
                "Mock SMS disabled in production"
            );
        }

        console.log(
            `[SMS MOCK] Recipient: ${maskPhoneNumber(to)}`
        );

        return {

            success: true,

            simulated: true,

            provider: "mock",

            status: "simulated",

            recipient: maskPhoneNumber(to)
        };
    }

    /* ======================================
       Live SMS
    ====================================== */

    const messagingServiceSid =
        process.env.TWILIO_MESSAGING_SERVICE_SID;

    const from =
        process.env.TWILIO_PHONE_NUMBER;

    if (!messagingServiceSid && !from) {

        throw new ApiError(
            503,
            "SMS sender not configured"
        );
    }

    const client = getTwilioClient();

    try {

        const payload = {
            to,
            body
        };

        if (messagingServiceSid) {

            payload.messagingServiceSid =
                messagingServiceSid;

        } else {

            payload.from = from;
        }

        const result = await client.messages.create(
            payload
        );

        if (
            !result.sid ||
            ["failed", "undelivered", "canceled"]
                .includes(result.status)
        ) {

            throw new Error(
                "SMS provider rejected message"
            );
        }

        return {

            success: true,

            simulated: false,

            provider: "twilio",

            messageId: result.sid,

            status: result.status,

            recipient: maskPhoneNumber(to)
        };

    } catch (error) {

        console.error(
            "SMS request failed:",
            error.code || error.name
        );

        throw new ApiError(
            503,
            "SMS request failed or requires reconciliation"
        );
    }
};

/* ==========================================
   Validate Template Reference
========================================== */

const validateReference = (reference) => {

    if (
        typeof reference !== "string" ||
        !/^[a-zA-Z0-9_-]{1,80}$/.test(reference)
    ) {

        throw new ApiError(
            400,
            "Invalid reference number"
        );
    }

    return reference;
};

/* ==========================================
   Format Amount
========================================== */

const formatAmount = (amount) => {

    if (
        !Number.isSafeInteger(amount) ||
        amount <= 0
    ) {

        throw new ApiError(
            400,
            "Invalid amount in paise"
        );
    }

    return (amount / 100).toFixed(2);
};

/* ==========================================
   Send OTP SMS
========================================== */

const sendOTPSMS = async (phone, otp) => {

    if (
        typeof otp !== "string" ||
        !/^\d{6}$/.test(otp)
    ) {

        throw new ApiError(
            400,
            "Invalid OTP"
        );
    }

    const message =
        `Kisan Connect: Your verification OTP is ${otp}. ` +
        `Valid for 5 minutes. Do not share it with anyone.`;

    return sendSMS(phone, message);
};

/* ==========================================
   Send Order Confirmation SMS
========================================== */

const sendOrderConfirmationSMS = async (
    phone,
    orderNumber
) => {

    const reference = validateReference(orderNumber);

    const message =
        `Kisan Connect: Your order ${reference} ` +
        `has been confirmed. Open the app for details.`;

    return sendSMS(phone, message);
};

/* ==========================================
   Send New Order SMS
========================================== */

const sendNewOrderSMS = async (
    phone,
    orderNumber
) => {

    const reference = validateReference(orderNumber);

    const message =
        `Kisan Connect: You have received a new order ` +
        `${reference}. Open the app to view details.`;

    return sendSMS(phone, message);
};

/* ==========================================
   Send Payment Success SMS
========================================== */

const sendPaymentSuccessSMS = async (
    phone,
    orderNumber,
    amount
) => {

    const reference = validateReference(orderNumber);

    const formattedAmount = formatAmount(amount);

    const message =
        `Kisan Connect: Payment of INR ${formattedAmount} ` +
        `for order ${reference} is successful.`;

    return sendSMS(phone, message);
};

/* ==========================================
   Send Offer Update SMS
========================================== */

const sendOfferUpdateSMS = async (
    phone,
    offerNumber,
    status
) => {

    const reference = validateReference(offerNumber);

    const allowedStatuses = [

        "pending",
        "countered",
        "accepted",
        "rejected",
        "cancelled",
        "expired",
        "converted"
    ];

    if (!allowedStatuses.includes(status)) {

        throw new ApiError(
            400,
            "Invalid offer status"
        );
    }

    const message =
        `Kisan Connect: Offer ${reference} status: ` +
        `${status}. Open the app for details.`;

    return sendSMS(phone, message);
};

/* ==========================================
   Send Delivery Update SMS
========================================== */

const sendDeliveryUpdateSMS = async (
    phone,
    orderNumber,
    status
) => {

    const reference = validateReference(orderNumber);

    const statuses = {

        ready_for_pickup: "ready for pickup",

        picked_up: "picked up",

        in_transit: "in transit",

        out_for_delivery: "out for delivery",

        delivered: "delivered",

        failed: "delivery unsuccessful",

        cancelled: "cancelled",

        returned: "returned"
    };

    if (!Object.hasOwn(statuses, status)) {

        throw new ApiError(
            400,
            "Invalid delivery status"
        );
    }

    const message =
        `Kisan Connect: Order ${reference} is ` +
        `${statuses[status]}. Open the app for details.`;

    return sendSMS(phone, message);
};

/* ==========================================
   Send Refund Confirmation SMS
========================================== */

const sendRefundConfirmationSMS = async (
    phone,
    orderNumber,
    amount
) => {

    const reference = validateReference(orderNumber);

    const formattedAmount = formatAmount(amount);

    const message =
        `Kisan Connect: A refund of INR ${formattedAmount} ` +
        `for order ${reference} has been processed.`;

    return sendSMS(phone, message);
};

/* ==========================================
   Send Profile Verification SMS
========================================== */

const sendVerificationSMS = async (
    phone,
    status
) => {

    if (!["verified", "rejected"].includes(status)) {

        throw new ApiError(
            400,
            "Invalid verification status"
        );
    }

    const message = status === "verified"

        ? "Kisan Connect: Your profile has been verified successfully."

        : "Kisan Connect: Your profile verification requires attention. Open the app for details.";

    return sendSMS(phone, message);
};

/* ==========================================
   Send Security Alert SMS
========================================== */

const sendSecurityAlertSMS = async (
    phone,
    event
) => {

    const events = {

        password_changed:
            "Your account password has been changed.",

        new_login:
            "A new device has signed into your account.",

        password_reset:
            "Your account password has been reset."
    };

    if (!Object.hasOwn(events, event)) {

        throw new ApiError(
            400,
            "Invalid security event"
        );
    }

    const message =
        `Kisan Connect: ${events[event]} ` +
        `If this was not you, secure your account immediately.`;

    return sendSMS(phone, message);
};

/* ==========================================
   Get SMS Delivery Status
   Internal Service Only
========================================== */

const getSMSStatus = async (messageId) => {

    if (
        typeof messageId !== "string" ||
        !/^(SM|MM)[a-fA-F0-9]{32}$/.test(messageId)
    ) {

        throw new ApiError(
            400,
            "Invalid SMS message ID"
        );
    }

    if (getSMSMode() !== "live") {

        throw new ApiError(
            503,
            "Live SMS service is not enabled"
        );
    }

    const client = getTwilioClient();

    try {

        const message = await client.messages(
            messageId
        ).fetch();

        return {

            messageId: message.sid,

            status: message.status,

            errorCode: message.errorCode || null,

            delivered: message.status === "delivered"
        };

    } catch (error) {

        console.error(
            "SMS status lookup failed:",
            error.code || error.name
        );

        throw new ApiError(
            503,
            "Unable to fetch SMS status"
        );
    }
};

/* ==========================================
   Exports
========================================== */

module.exports = {

    normalizePhoneNumber,

    maskPhoneNumber,

    sendSMS,

    sendOTPSMS,

    sendOrderConfirmationSMS,

    sendNewOrderSMS,

    sendPaymentSuccessSMS,

    sendOfferUpdateSMS,

    sendDeliveryUpdateSMS,

    sendRefundConfirmationSMS,

    sendVerificationSMS,

    sendSecurityAlertSMS,

    getSMSStatus
};
