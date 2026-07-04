const mongoose = require("mongoose");

const storySchema = new mongoose.Schema({

    userId:{

        type:String,

        required:true

    },

    image:{

        type:String,

        default:""

    },

    caption:{

        type:String,

        default:""

    },

    createdAt:{

        type:Date,

        default:Date.now,

        expires:86400

    }

});

module.exports = mongoose.model(

    "Story",

    storySchema

);