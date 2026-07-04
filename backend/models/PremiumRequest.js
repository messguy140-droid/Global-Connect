const mongoose = require("mongoose");

const PremiumRequestSchema = new mongoose.Schema({

    user:{

        type:mongoose.Schema.Types.ObjectId,

        ref:"User",

        required:true

    },

    paymentMethod:{

        type:String,

        required:true

    },

    amount:{

        type:Number,

        default:4.99

    },

    status:{

        type:String,

        default:"Pending"

    },

    createdAt:{

        type:Date,

        default:Date.now

    }

});

module.exports = mongoose.model(

    "PremiumRequest",

    PremiumRequestSchema

);