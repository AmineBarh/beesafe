const mongoose = require('mongoose');
const Mesure = require('./models/Mesure');
require('dotenv').config();

(async () => {
    try {
        await mongoose.connect(process.env.MONGO_URI, {
            useNewUrlParser: true,
            useUnifiedTopology: true,
        });
        
        console.log('--- Searching for future or anomalous Mesures ---');
        
        // Find any documents in the future
        const now = new Date();
        const futureDocs = await Mesure.find({ timestamp: { $gt: now } }).lean();
        console.log(`Found ${futureDocs.length} documents in the future (timestamp > ${now.toISOString()})`);
        
        if (futureDocs.length > 0) {
            console.log('Sample future docs:');
            futureDocs.slice(0, 5).forEach(d => {
                console.log(` - _id: ${d._id}, weight: ${d.weight}g, timestamp: ${d.timestamp.toISOString()}`);
            });
            
            // Delete them to clean up the chart!
            const res = await Mesure.deleteMany({ timestamp: { $gt: now } });
            console.log(`Deleted ${res.deletedCount} anomalous future documents from the database.`);
        } else {
            console.log('No future documents found. Let me search for weight ~66580g...');
            const heavyDocs = await Mesure.find({ weight: { $gt: 60000 } }).lean();
            console.log(`Found ${heavyDocs.length} documents with weight > 60kg`);
            heavyDocs.slice(0, 5).forEach(d => {
                console.log(` - _id: ${d._id}, weight: ${d.weight}g, timestamp: ${d.timestamp.toISOString()}`);
            });
        }
        
        process.exit(0);
    } catch (err) {
        console.error(err);
        process.exit(1);
    }
})();
