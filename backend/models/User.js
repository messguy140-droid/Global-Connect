const mongoose = require("mongoose");

const userSchema = new mongoose.Schema({

    // Personal Info
    fullName: String,

    email: {
        type: String,
        unique: true
    },

    password: String,

    age: Number,

    gender: String,

    country: String,

    whatsapp: String,

    occupation: String,

    // Profile Details
    bio: {
        type: String,
        default: ""
    },

    interests: {
        type: String,
        default: ""
    },

    lookingFor: {
        type: String,
        default: ""
    },

    profilePicture: {
        type: String,
        default: ""
    },

    // 🌍 Global Connect Passport
    passportNumber: {
        type: String,
        default: ""
    },

    passportVerified: {
        type: Boolean,
        default: false
    },

    passportIssuedAt: {
        type: Date,
        default: null
    },

    // 💎 VIP Membership
    vip: {

        active: {
            type: Boolean,
            default: false
        },

        plan: {
            type: String,
            default: "Free"
        },

        startedAt: {
            type: Date,
            default: null
        },

        expiresAt: {
            type: Date,
            default: null
        }

    },

    // Achievements
    achievements: {
        type: [String],
        default: []
    },

    // System Settings & Status
    membership: {
        type: String,
        default: "Free"
    },

    verificationStatus: {
        type: String,
        default: "Pending"
    },

    status: {
        type: String,
        default: "Active"
    },

    role: {
        type: String,
        default: "User"
    },

    online: {
        type: Boolean,
        default: false
    },

    lastSeen: {
        type: Date,
        default: Date.now
    },

    // Password Reset
    resetCode: {
        type: String,
        default: ""
    },

    resetCodeExpiry: {
        type: Date,
        default: null
    }

});

module.exports = mongoose.model("User", userSchema);