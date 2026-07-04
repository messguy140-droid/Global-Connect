const mongoose = require("mongoose");

const notificationSchema = new mongoose.Schema({

    userId:{
        type:mongoose.Schema.Types.ObjectId,
        ref:"User"
    },

    // Who triggered this notification
    senderId:{
        type:String,
        default:""
    },

    // Where should the notification open
    targetId:{
        type:String,
        default:""
    },

    title:String,

    message:String,

    type:{
        type:String,
        default:"general"
    },

    read:{
        type:Boolean,
        default:false
    }

},{
    timestamps:true
});

module.exports = mongoose.model(
    "Notification",
    notificationSchema
);