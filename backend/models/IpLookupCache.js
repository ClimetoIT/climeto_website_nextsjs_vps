import mongoose, { Schema } from "mongoose";

const ipLookupCacheSchema = new Schema(
  {
    ip: { type: String, required: true, unique: true, index: true },
    asn: { type: String, default: "" },
    orgName: { type: String, default: "" },
    domain: { type: String, default: "" },
    country: { type: String, default: "" },
    countryCode: { type: String, default: "" },
    lookedUpAt: { type: Date, default: Date.now, index: true },
  },
  { timestamps: true }
);

const IpLookupCache =
  mongoose.models.IpLookupCache ||
  mongoose.model("IpLookupCache", ipLookupCacheSchema);

export default IpLookupCache;
