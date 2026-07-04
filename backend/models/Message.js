const mongoose = require("mongoose");

const messageSchema = new mongoose.Schema({

    senderId:{
        type:String,
        required:true
    },

    receiverId:{
        type:String,
        required:true
    },

    // text message
    message:{
        type:String,
        default:""
    },

    // image attachment
    image:{
        type:String,
        default:""
    },

    // voice attachment
    voice:{
        type:String,
        default:""
    },

    // voice duration (seconds)
    voiceDuration:{
        type:Number,
        default:0
    },

    // future file attachment
    file:{
        type:String,
        default:""
    },

    // message type
    type:{
        type:String,
        default:"text"
        // text | image | voice | file
    },

    seen:{
        type:Boolean,
        default:false
    },

    reaction:{
        type:String,
        default:""
    },

    reactionBy:{
        type:String,
        default:""
    },

    createdAt:{
        type:Date,
        default:Date.now
    }

});

module.exports = mongoose.model(
    "Message",
    messageSchema
);