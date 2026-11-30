require('dotenv').config();
const connectDB = require('./config/db');
const app = require('./app');

const PORT = process.env.PORT || 5000;

connectDB()
  .then(() => {
    app.listen(PORT, () => console.log(`ORION server running on port ${PORT} (Phase 6)`));
  })
  .catch((err) => {
    console.error('Failed to start ORION server:', err.message);
    process.exit(1);
  });

module.exports = app;
