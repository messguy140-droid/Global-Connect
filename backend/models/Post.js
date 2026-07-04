const mongoose = require("mongoose");

const postSchema = new mongoose.Schema({

    userId:{
        type:String,
        required:true
    },

    text:{
        type:String,
        default:""
    },

    image:{
        type:String,
        default:""
    },

    likes:{
        type:[String],
        default:[]
    },

    comments:[

        {

            userId:String,

            fullName:String,

            profilePicture:String,

            text:String,

            createdAt:{

                type:Date,

                default:Date.now
                
            }

        }

    ],

    createdAt:{
        type:Date,
        default:Date.now
    }

});

module.exports = mongoose.model("Post", postSchema);