const mongoose = require('mongoose');

const messageSchema = new mongoose.Schema({
    senderId: {
        type: String,
        required: true
    },

    receiverId: {
        type: String,
        required: true
    },

    message: {
        type: String,
        required: true
    },
    image: {
        type: String,
        default: ""
    },

    seen: {
        type: Boolean,
        default: false
    },

    createdAt: {
        type: Date,
        default: Date.now
    }
});
exports.messageSchema = messageSchema;
