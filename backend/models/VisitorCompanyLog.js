import mongoose, { Schema } from "mongoose";

const visitorCompanyLogSchema = new Schema(
  {
    timestamp: { type: Date, default: Date.now, index: true },
    sessionId: { type: String, default: "", index: true },
    ip: { type: String, required: true, index: true },
    path: { type: String, default: "" },
    asn: { type: String, default: "" },
    orgName: { type: String, default: "" },
    domain: { type: String, default: "" },
    country: { type: String, default: "" },
    countryCode: { type: String, default: "" },
  },
  { timestamps: true }
);

const VisitorCompanyLog =
  mongoose.models.VisitorCompanyLog ||
  mongoose.model("VisitorCompanyLog", visitorCompanyLogSchema);

export default VisitorCompanyLog;
