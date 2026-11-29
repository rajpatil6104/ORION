const mongoose = require('mongoose');

const taskSchema = new mongoose.Schema(
  {
    projectId: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', required: true },
    title: { type: String, required: [true, 'Task title is required'], trim: true },
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', default: null },
    status: {
      type: String,
      enum: ['todo', 'in-progress', 'done', 'blocked'],
      default: 'todo',
    },
    priority: { type: String, enum: ['low', 'medium', 'high'], default: 'medium' },
    dueDate: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    estimatedHours: { type: Number, min: 0, default: 0 },
    actualHours: { type: Number, min: 0, default: 0 },
  },
  { timestamps: true }
);

taskSchema.index({ projectId: 1, assignedTo: 1 });

// Stamp completedAt automatically when a task moves to "done".
taskSchema.pre('save', function setCompletedAt(next) {
  if (this.isModified('status')) {
    this.completedAt = this.status === 'done' ? new Date() : null;
  }
  next();
});

module.exports = mongoose.model('Task', taskSchema);
