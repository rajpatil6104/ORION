const mongoose = require('mongoose');

// Team / pod (PDF 01 NX-009, PDF 02 §6 "teams" + "team_members").
// Membership is the members array here (the MongoDB equivalent of the
// team_members join table); a member's Employee record also carries
// teamId so the Employees page can show the team without a second query.
// Employee.team (plain string) is kept as well — see Employee.js.
const teamSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Team name is required'],
      unique: true,
      trim: true,
    },
    description: { type: String, default: '', trim: true },
    lead: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', default: null },
    members: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Employee' }],
  },
  { timestamps: true }
);

module.exports = mongoose.model('Team', teamSchema);
