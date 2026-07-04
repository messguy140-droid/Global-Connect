const mongoose = require("mongoose");

const matchRequestSchema = new mongoose.Schema({
    senderId: {
        type: String,
        required: true
    },

    receiverId: {
        type: String,
        required: true
    },

    status: {
        type: String,
        default: "Pending"
    },

    approved: {
        type: Boolean,
        default: false
    },

    createdAt: {
        type: Date,
        default: Date.now
    }
});

module.exports = mongoose.model("MatchRequest", matchRequestSchema);