const mongoose = require('mongoose');

const employeeSchema = new mongoose.Schema(
  {
    name: { type: String, required: [true, 'Name is required'], trim: true },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^\S+@\S+\.\S+$/, 'Please provide a valid email address'],
    },
    // Job title / role in the organisation, e.g. "Backend Developer".
    title: { type: String, required: [true, 'Title is required'], trim: true },
    skills: { type: [String], default: [] },
    // Team grouping is a plain field — no separate Teams collection (per the plan).
    team: { type: String, required: [true, 'Team is required'], trim: true },
    // NEXUS (PDF 01 NX-009): link to a Team record. The plain `team`
    // string is KEPT as the display/group label — INSIGHT groups by it
    // and the Employees page groups by it — so changing it would break
    // existing analytics. `teamId` is the record link; the Team's
    // members array is the source of truth for membership, and the
    // teams routes keep teamId in sync when members change.
    teamId: { type: mongoose.Schema.Types.ObjectId, ref: 'Team', default: null },
    availabilityStatus: {
      type: String,
      enum: ['available', 'busy', 'on-leave'],
      default: 'available',
    },
    managerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Employee', employeeSchema);
