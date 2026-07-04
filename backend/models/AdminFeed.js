const mongoose = require("mongoose");

const AdminFeedSchema = new mongoose.Schema({

    text:{
        type:String,
        default:""
    },

    image:{
        type:String,
        default:""
    },

    createdAt:{
        type:Date,
        default:Date.now
    }

});

module.exports = mongoose.model(
    "AdminFeed",
    AdminFeedSchema
);