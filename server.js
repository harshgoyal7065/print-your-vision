// Print My Vision - Backend Server (Image-to-Image with HF Client)
// Install required packages: npm install express multer @huggingface/inference dotenv cors

const express = require('express');
const multer = require('multer');
const { HfInference } = require('@huggingface/inference');
const cors = require('cors');
const path = require('path')
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json());

// Configure multer for file uploads (store in memory)
const storage = multer.memoryStorage();
const upload = multer({
  storage: storage,
  limits: {
    fileSize: 10 * 1024 * 1024, // 10MB limit
  },
  fileFilter: (req, file, cb) => {
    // Accept images only
    if (!file.mimetype.startsWith('image/')) {
      return cb(new Error('Only image files are allowed!'), false);
    }
    cb(null, true);
  }
});

// Initialize Hugging Face Inference Client
const HF_API_KEY = process.env.HUGGING_FACE_API_KEY;
const hf = new HfInference(HF_API_KEY);

// Available Image-to-Image models
const MODELS = {
  QWEN_IMAGE_EDIT: 'Qwen/Qwen-Image-Edit', // Recommended by HF for image editing
};

const CURRENT_MODEL = MODELS.QWEN_IMAGE_EDIT;

// Helper function to generate vision board using image-to-image
async function generateVisionBoard(imageBuffer, prompt) {
  try {
    console.log(`Using model: ${CURRENT_MODEL}`);
    console.log(`Prompt: ${prompt.substring(0, 100)}...`);

    // Convert buffer to Blob
    const imageBlob = new Blob([imageBuffer], { type: 'image/jpeg' });
    console.log(imageBlob)

    // Call image-to-image API
    const result = await hf.imageToImage({
      inputs: imageBlob,
      model: CURRENT_MODEL,
      parameters: {
        prompt: prompt,
        negative_prompt: "low quality, blurry, distorted, ugly, bad composition, watermark",
        num_inference_steps: 30,
        guidance_scale: 7.5,
      }
    });

    // Convert result to buffer
    const response = await result.arrayBuffer();
    return Buffer.from(response);

  } catch (error) {
    console.error('Hugging Face API Error:', error.message);
    
    // Check for specific error types
    if (error.message.includes('Model') && error.message.includes('is currently loading')) {
      throw new Error('Model is loading. Please wait 20-30 seconds and try again.');
    }
    
    if (error.message.includes('Invalid API token') || error.message.includes('401')) {
      throw new Error('Invalid API key. Please check your HUGGING_FACE_API_KEY.');
    }

    if (error.message.includes('not found') || error.message.includes('404')) {
      throw new Error(`Model ${CURRENT_MODEL} not found or not available.`);
    }

    throw error;
  }
}

// Fallback: Try alternative method with direct API call
// async function generateVisionBoardFallback(imageBuffer, prompt) {
//   try {
//     console.log('Trying fallback method with text-to-image...');
    
//     // Use text-to-image as fallback with enhanced prompt
//     const enhancedPrompt = `Based on an uploaded image, create: ${prompt}`;
    
//     const result = await hf.textToImage({
//       model: 'stabilityai/stable-diffusion-2-1',
//       inputs: enhancedPrompt,
//       parameters: {
//         negative_prompt: "low quality, blurry",
//         num_inference_steps: 30,
//       }
//     });

//     const arrayBuffer = await result.arrayBuffer();
//     return Buffer.from(arrayBuffer);
    
//   } catch (error) {
//     console.error('Fallback method also failed:', error.message);
//     throw error;
//   }
// }

// Main endpoint to generate vision board
app.post('/api/generate-vision', upload.single('image'), async (req, res) => {
  try {
    // Validate request
    if (!req.file) {
      return res.status(400).json({ error: 'No image file uploaded' });
    }

    console.log('=== New Request ===');
    console.log('Image:', req.file.originalname, `(${req.file.size} bytes)`);
    console.log('MIME type:', req.file.mimetype);

    // Get custom prompt from request or use default
    const userPrompt = req.body.prompt || '';
    
    // Build enhanced prompt for vision board aesthetic
    let finalPrompt;
    
    if (userPrompt) {
      finalPrompt = `Transform this image into an artistic vision board poster: ${userPrompt}. Style: vibrant colors, inspirational design, motivational aesthetic, beautiful typography, modern poster layout, uplifting mood, perfect for printing`;
    } else {
      finalPrompt = 'Transform this into an artistic vision board poster with vibrant colors, inspirational quotes overlay, motivational imagery, beautiful typography, modern design, uplifting aesthetic, high quality printable art';
    }

    console.log('Generating vision board...', req.file.buffer);

    // Try image-to-image first
    let generatedImageBuffer;
    // generatedImageBuffer = await generateVisionBoard(req.file.buffer, finalPrompt);
    // console.log('Image to image', generatedImageBuffer)
    try {
      generatedImageBuffer = await generateVisionBoard(req.file.buffer, finalPrompt);
    } catch (imageToImageError) {
      console.log('Image-to-image failed, trying fallback method...');
      console.log('Error was:', imageToImageError.message);
      
      // Try fallback method
      // generatedImageBuffer = await generateVisionBoardFallback(req.file.buffer, finalPrompt);
    }

    console.log('✓ Image generated successfully!');
    // console.log(`Output size: ${generatedImageBuffer.length} bytes`);

    // Send the generated image back
    res.set({
      'Content-Type': 'image/png',
      'Content-Disposition': 'attachment; filename="vision-board.png"',
      // 'Content-Length': generatedImageBuffer.length
    });
    res.send(generatedImageBuffer);

  } catch (error) {
    console.error('❌ Error generating vision board:', error.message, error);
    
    if (error.message.includes('Model is loading')) {
      return res.status(503).json({ 
        error: 'AI model is loading',
        message: 'Please wait 20-30 seconds and try again. The model needs to warm up.',
        retryAfter: 30
      });
    }
    
    if (error.message.includes('Invalid API key')) {
      return res.status(401).json({ 
        error: 'Authentication failed',
        message: 'Please check your Hugging Face API key in .env file'
      });
    }

    if (error.message.includes('not found')) {
      return res.status(404).json({
        error: 'Model not available',
        message: `The model ${CURRENT_MODEL} is not available. Try updating the CURRENT_MODEL variable.`
      });
    }
    
    res.status(500).json({ 
      error: 'Failed to generate vision board',
      message: error.message 
    });
  }
});


// Health check endpoint
app.get('/api/health', (req, res) => {
  res.json({ 
    status: 'ok', 
    service: 'Print My Vision API',
    model: CURRENT_MODEL,
    modelType: 'image-to-image',
    clientLibrary: '@huggingface/inference',
    timestamp: new Date().toISOString()
  });
});

// Get available models
app.get('/api/models', (req, res) => {
  res.json({
    currentModel: CURRENT_MODEL,
    availableModels: Object.entries(MODELS).map(([key, value]) => ({
      name: key,
      id: value,
      description: key === 'QWEN_IMAGE_EDIT' ? 'Recommended by Hugging Face for image editing' :
                   key === 'INSTRUCT_PIX2PIX' ? 'Classic instruction-based image editing' :
                   'Depth-based image control'
    })),
    note: 'Change CURRENT_MODEL in server.js to switch models'
  });
});

// Error handling middleware
app.use((error, req, res, next) => {
  if (error instanceof multer.MulterError) {
    if (error.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ error: 'File is too large. Maximum size is 10MB.' });
    }
    return res.status(400).json({ error: error.message });
  }
  
  console.error('Unhandled error:', error);
  res.status(500).json({ error: 'Internal server error', message: error.message });
});

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// Start server
app.listen(PORT, () => {
  console.log('='.repeat(60));
  console.log('🚀 Print My Vision API Server Started!');
  console.log('='.repeat(60));
  console.log(`📍 Port: ${PORT}`);
  console.log(`🎨 Model: ${CURRENT_MODEL}`);
  console.log(`📦 Library: @huggingface/inference`);
  console.log(`🔑 API Key: ${HF_API_KEY ? '✓ Set' : '✗ Missing'}`);
  console.log('='.repeat(60));
  console.log(`🌐 Endpoints:`);
  console.log(`   POST http://localhost:${PORT}/api/generate-vision`);
  console.log(`   GET  http://localhost:${PORT}/api/health`);
  console.log(`   GET  http://localhost:${PORT}/api/test-hf`);
  console.log(`   GET  http://localhost:${PORT}/api/models`);
  console.log('='.repeat(60));
});

module.exports = app;