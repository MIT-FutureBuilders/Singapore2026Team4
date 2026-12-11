// Settings the pipeline reads. Class names come from the model's metadata when present;
// this COCO list is only the fallback for the temporary YOLO11n model.
export const COCO_CLASSES = ['person','bicycle','car','motorcycle','airplane','bus','train','truck','boat','traffic light','fire hydrant','stop sign','parking meter','bench','bird','cat','dog','horse','sheep','cow','elephant','bear','zebra','giraffe','backpack','umbrella','handbag','tie','suitcase','frisbee','skis','snowboard','sports ball','kite','baseball bat','baseball glove','skateboard','surfboard','tennis racket','bottle','wine glass','cup','fork','knife','spoon','bowl','banana','apple','sandwich','orange','broccoli','carrot','hot dog','pizza','donut','cake','chair','couch','potted plant','bed','dining table','toilet','tv','laptop','mouse','remote','keyboard','cell phone','microwave','oven','toaster','sink','refrigerator','book','clock','vase','scissors','teddy bear','hair drier','toothbrush'];

export const CONFIG = {
  modelUrl: '/models/best.onnx',
  maxSide: 1500,
  faceExpand: 0.3,
  minBrightness: 45,   // mean luma 0–255
  minSharpness: 60,    // variance of Laplacian on a 400px greyscale copy
  guestScansPerDay: 3,
  userScansPerDay: 20,
  // detector
  minScore: 0.25,          // keep detections above this
  unsureScore: 0.5,        // below this, ask Claude to identify the blurred crop
  maxIdentifyPerScan: 5,
  // never treated as items to tidy (people for privacy; furniture and appliances stay put)
  ignoreLabels: ['person', 'bed', 'couch', 'chair', 'dining table', 'toilet', 'tv', 'refrigerator', 'oven', 'sink', 'microwave', 'toaster', 'potted plant', 'bench', 'car', 'bicycle', 'motorcycle', 'airplane', 'bus', 'train', 'truck', 'boat', 'traffic light', 'fire hydrant', 'stop sign', 'parking meter', 'bird', 'cat', 'dog', 'horse', 'sheep', 'cow', 'elephant', 'bear', 'zebra', 'giraffe', 'clock'],
  // embeddings
  clipModel: 'Xenova/clip-vit-base-patch32',
  correctionMatch: 0.86,   // reuse a saved correction when a new crop is this similar
  // face blur (MediaPipe runtime is bundled; the model downloads once, then is cached)
  mediapipeBundle: '/vendor/mediapipe/vision_bundle.mjs',
  mediapipeWasm: '/vendor/mediapipe/wasm',
  faceModel: 'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite',
};
