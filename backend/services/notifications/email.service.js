const nodemailer = require("nodemailer");

const ApiError = require("../../utils/ApiError");

/* ==========================================
   Email Configuration
========================================== */

let transporter = null;

const getTransporter = () => {

    const {
        SMTP_HOST,
        SMTP_PORT,
        SMTP_SECURE,
        SMTP_USER,
        SMTP_PASS
    } = process.env;

    if (
        !SMTP_HOST ||
        !SMTP_USER ||
        !SMTP_PASS
    ) {
        throw new ApiError(
            503,
            "Email service is not configured"
        );
    }

    if (!transporter) {

        const port = Number(SMTP_PORT || 587);

        const secure = SMTP_SECURE === "true";

        transporter = nodemailer.createTransport({
            host: SMTP_HOST,
            port,
            secure,
            requireTLS: !secure,

            auth: {
                user: SMTP_USER,
                pass: SMTP_PASS
            },

            connectionTimeout: 10000,
            greetingTimeout: 10000,
            socketTimeout: 30000
        });
    }

    return transporter;
};

/* ==========================================
   Escape HTML
========================================== */

const escapeHTML = (value = "") => {

    return String(value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
};

/* ==========================================
   Common Email Template
========================================== */

const emailTemplate = (title, content) => {

    return `
        <!DOCTYPE html>
        <html lang="en">
        <head>
            <meta charset="UTF-8">
            <meta name="viewport"
                  content="width=device-width, initial-scale=1">
        </head>

        <body style="
            margin:0;
            padding:20px;
            background:#f4f7f4;
            font-family:Arial,sans-serif;
            color:#333;
        ">

            <div style="
                max-width:600px;
                margin:auto;
                background:#ffffff;
                border-radius:12px;
                overflow:hidden;
                border:1px solid #dddddd;
            ">

                <div style="
                    background:#166534;
                    padding:25px;
                    text-align:center;
                    color:#ffffff;
                ">
                    <h1 style="margin:0;">
                        Kisan Connect
                    </h1>

                    <p>
                        Connecting Farmers and Buyers
                    </p>
                </div>

                <div style="padding:30px;">

                    <h2 style="color:#166534;">
                        ${escapeHTML(title)}
                    </h2>

                    ${content}

                </div>

                <div style="
                    background:#f0fdf4;
                    padding:20px;
                    text-align:center;
                    font-size:12px;
                    color:#666;
                ">
                    <p>
                        This is an automated email.
                        Please do not reply.
                    </p>

                    <p>
                        &copy; ${new Date().getFullYear()}
                        Kisan Connect
                    </p>
                </div>

            </div>

        </body>
        </html>
    `;
};

/* ==========================================
   Send Email
========================================== */

const sendEmail = async ({
    to,
    subject,
    text,
    html
}) => {

    if (!to || !subject || (!text && !html)) {

        throw new ApiError(
            400,
            "Email details are incomplete"
        );
    }

    const mailer = getTransporter();

    try {

        const result = await mailer.sendMail({

            from: {
                name:
                    process.env.EMAIL_FROM_NAME ||
                    "Kisan Connect",

                address: process.env.SMTP_USER
            },

            to,
            subject,
            text,
            html
        });

        if (!result.accepted?.length) {
            throw new Error("Email not accepted");
        }

        return {
            success: true,
            messageId: result.messageId
        };

    } catch (error) {

        console.error(
            "Email delivery error:",
            error.code || error.name
        );

        throw new ApiError(
            503,
            "Unable to send email. Please try again later."
        );
    }
};

/* ==========================================
   Send OTP Email
========================================== */

const sendOTPEmail = async (
    email,
    otp,
    purpose
) => {

    if (
        !["email_verification", "password_reset"]
            .includes(purpose)
    ) {
        throw new ApiError(
            400,
            "Invalid OTP purpose"
        );
    }

    if (!/^\d{6}$/.test(String(otp))) {
        throw new ApiError(400, "Invalid OTP");
    }

    const isPasswordReset =
        purpose === "password_reset";

    const title = isPasswordReset
        ? "Reset Your Password"
        : "Verify Your Email Address";

    const content = `
        <p>Hello,</p>

        <p>
            Use the following One-Time Password
            to complete your request.
        </p>

        <div style="
            background:#f0fdf4;
            border:1px dashed #16a34a;
            border-radius:8px;
            padding:20px;
            text-align:center;
            margin:25px 0;
            font-size:32px;
            font-weight:bold;
            letter-spacing:8px;
            color:#166534;
        ">
            ${escapeHTML(otp)}
        </div>

        <p>
            This OTP is valid for
            <strong>5 minutes.</strong>
        </p>

        <p>
            Do not share this OTP with anyone.
        </p>

        <p>
            If you did not request this OTP,
            you can ignore this email.
        </p>

        <p>Regards,<br>Kisan Connect Team</p>
    `;

    return sendEmail({
        to: email,

        subject: `${title} | Kisan Connect`,

        text:
            `Your Kisan Connect OTP is ${otp}. ` +
            "Valid for 5 minutes. Do not share it.",

        html: emailTemplate(title, content)
    });
};

/* ==========================================
   Send Welcome Email
========================================== */

const sendWelcomeEmail = async (
    email,
    fullName
) => {

    const safeName = escapeHTML(fullName);

    const content = `
        <p>Hello ${safeName},</p>

        <p>
            Welcome to the Kisan Connect community!
        </p>

        <p>
            Our platform helps farmers, buyers
            and FPOs connect and trade agricultural
            products.
        </p>

        <p>
            Complete your profile to get started.
        </p>

        <p>Regards,<br>Kisan Connect Team</p>
    `;

    return sendEmail({
        to: email,

        subject: "Welcome to Kisan Connect!",

        text:
            `Hello ${fullName}, welcome to Kisan Connect!`,

        html: emailTemplate(
            "Welcome to Kisan Connect",
            content
        )
    });
};

/* ==========================================
   Send Password Changed Email
========================================== */

const sendPasswordChangedEmail = async (
    email,
    fullName
) => {

    const safeName = escapeHTML(fullName);

    const content = `
        <p>Hello ${safeName},</p>

        <p>
            Your Kisan Connect account password
            has been changed successfully.
        </p>

        <p>
            If you did not make this change,
            reset your password immediately
            and contact support.
        </p>

        <p>Regards,<br>Kisan Connect Team</p>
    `;

    return sendEmail({
        to: email,

        subject:
            "Security Alert: Password Changed",

        text:
            "Your Kisan Connect password has changed. " +
            "If this was not you, reset your password immediately.",

        html: emailTemplate(
            "Password Changed",
            content
        )
    });
};

/* ==========================================
   Verify SMTP Connection
========================================== */

const verifyEmailConnection = async () => {

    const mailer = getTransporter();

    try {

        await mailer.verify();

        return true;

    } catch (error) {

        console.error(
            "SMTP connection error:",
            error.code || error.name
        );

        throw new ApiError(
            503,
            "Email server connection failed"
        );
    }
};

/* ==========================================
   Exports
========================================== */

module.exports = {
    sendEmail,
    sendOTPEmail,
    sendWelcomeEmail,
    sendPasswordChangedEmail,
    verifyEmailConnection
};