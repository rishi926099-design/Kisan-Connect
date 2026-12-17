const { randomUUID } = require("crypto");
const mongoose = require("mongoose");

const AuditLog = require("../models/audit/auditLog.model");


// Generate request tracking ID

const requestTracker = (req, res, next) => {

    req.requestId = randomUUID();

    res.setHeader("X-Request-ID", req.requestId);

    next();
};


// Save audit log

const createAuditLog = async (data) => {

    try {

        return await AuditLog.create(data);

    } catch (error) {

        console.error("Audit Log Error:", {
            name: error.name,
            requestId: data.requestId
        });

        return null;
    }
};


// Reusable audit middleware

const auditMiddleware = ({
    action,
    resource,
    description = "",
    severity = "info"
}) => {

    return (req, res, next) => {

        if (!req.requestId) {
            req.requestId = randomUUID();
        }

        res.once("finish", () => {

            const statusCode = res.statusCode;

            const status =
                statusCode >= 400
                    ? "failure"
                    : "success";

            const resourceId =
                res.locals.auditResourceId ||
                req.params?.id ||
                null;

            const validResourceId =
                mongoose.isObjectIdOrHexString(resourceId)
                    ? resourceId
                    : null;

            void createAuditLog({

                user: req.user?._id || null,

                userRole: req.user?.role || "guest",

                action,

                resource,

                resourceId: validResourceId,

                description,

                requestId: req.requestId,

                requestMethod: req.method,

                requestPath: req.originalUrl.split("?")[0],

                ipAddress: req.ip || "",

                userAgent: String(
                    req.headers["user-agent"] || ""
                ).slice(0, 500),

                status,

                statusCode,

                severity:
                    statusCode >= 500
                        ? "high"
                        : severity
            });
        });

        next();
    };
};


module.exports = {
    requestTracker,
    createAuditLog,
    auditMiddleware
};