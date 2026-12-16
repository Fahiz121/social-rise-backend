import express from "express";
import "dotenv/config";
import cors from "cors";
import { MongoClient, ObjectId } from "mongodb";
import { createRemoteJWKSet, jwtVerify } from "jose";

const app = express();
app.use(cors());
app.use(express.json());
const PORT = process.env.PORT || 8000;

const client = new MongoClient(process.env.MONGODB_URI);

export async function connectToMongoDB() {
  try {
    await client.connect();
    console.log("You successfully connected to MongoDB!");
    return client;
  } catch (err) {
    console.dir(err);
  }
}

const mongoClient = await connectToMongoDB();
const db = mongoClient.db("social-rise");
const eventsCollection = db.collection("events");
const joinedEventsCollection = db.collection("joinedEvents");

const CLIENT_URL = (process.env.CLIENT_URL || "http://localhost:3000").replace(
  /\/$/,
  "",
);
const JWKS = createRemoteJWKSet(new URL(`${CLIENT_URL}/api/auth/jwks`));

const EVENT_FIELDS = [
  "title",
  "description",
  "eventType",
  "thumbnailImageUrl",
  "location",
  "eventDate",
];

function getTodayDateString() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function isFutureEventDate(value) {
  if (typeof value !== "string" || !value.trim()) return false;
  const trimmed = value.trim();

  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed > getTodayDateString();
  }

  const date = new Date(trimmed);
  return !Number.isNaN(date.getTime()) && date.getTime() > Date.now();
}

function validateEventBody(body) {
  const values = {};

  for (const field of EVENT_FIELDS) {
    const raw = body?.[field];
    if (typeof raw !== "string" || !raw.trim()) {
      return { error: "All event fields are required." };
    }
    values[field] = raw.trim();
  }

  try {
    const url = new URL(values.thumbnailImageUrl);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return { error: "Thumbnail image URL must start with http:// or https://." };
    }
  } catch {
    return { error: "Please provide a valid thumbnail image URL." };
  }

  if (!isFutureEventDate(values.eventDate)) {
    return { error: "Event date must be in the future." };
  }

  return { values };
}

const verifyToken = async (req, res, next) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ message: "Please log in to continue." });
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return res.status(401).json({ message: "Please log in to continue." });
  }

  try {
    const { payload } = await jwtVerify(token, JWKS);
    const email =
      typeof payload.email === "string" ? payload.email.toLowerCase() : "";

    if (!email) {
      return res.status(401).json({ message: "Invalid session token." });
    }

    req.user = {
      id: String(payload.sub ?? payload.id ?? ""),
      name: typeof payload.name === "string" ? payload.name : "",
      email,
    };

    return next();
  } catch {
    return res
      .status(401)
      .json({ message: "Your session has expired. Please log in again." });
  }
};

app.get("/", (req, res) => {
  res.send("Social Rise API is running.");
});

app.post("/create-event", verifyToken, async (req, res) => {
  const { values, error } = validateEventBody(req.body);
  if (error) {
    return res.status(400).json({ message: error });
  }

  const event = {
    ...values,
    creatorEmail: req.user.email,
    creatorName: req.user.name,
    createdAt: new Date(),
  };

  const result = await eventsCollection.insertOne(event);
  res.status(201).send({ ...result, event: { _id: result.insertedId, ...event } });
});

app.get("/upcoming-events", async (req, res) => {
  const today = getTodayDateString();
  const result = await eventsCollection
    .find({ eventDate: { $gte: today } })
    .sort({ eventDate: 1 })
    .toArray();
  res.send(result);
});

app.get("/recent-upcoming-events", async (req, res) => {
  const today = getTodayDateString();
  const result = await eventsCollection
    .find({ eventDate: { $gte: today } })
    .sort({ eventDate: 1 })
    .limit(6)
    .toArray();
  res.send(result);
});

app.get("/upcoming-events/:id", async (req, res) => {
  const { id } = req.params;

  if (!ObjectId.isValid(id)) {
    return res.status(400).json({ message: "Invalid event id." });
  }

  const result = await eventsCollection.findOne({ _id: new ObjectId(id) });

  if (!result) {
    return res.status(404).json({ message: "Event not found." });
  }

  res.send(result);
});

app.get("/my-events", verifyToken, async (req, res) => {
  const result = await eventsCollection
    .find({ creatorEmail: req.user.email })
    .sort({ eventDate: 1 })
    .toArray();
  res.send(result);
});

app.patch("/upcoming-events/:id", verifyToken, async (req, res) => {
  const { id } = req.params;

  if (!ObjectId.isValid(id)) {
    return res.status(400).json({ message: "Invalid event id." });
  }

  const eventId = new ObjectId(id);
  const existing = await eventsCollection.findOne({ _id: eventId });

  if (!existing) {
    return res.status(404).json({ message: "Event not found." });
  }

  if (existing.creatorEmail !== req.user.email) {
    return res
      .status(403)
      .json({ message: "You can only update events you created." });
  }

  const { values, error } = validateEventBody(req.body);
  if (error) {
    return res.status(400).json({ message: error });
  }

  const result = await eventsCollection.updateOne(
    { _id: eventId },
    { $set: values },
  );

  res.send({ ...result, event: { ...existing, ...values } });
});

app.delete("/upcoming-events/:id", verifyToken, async (req, res) => {
  const { id } = req.params;

  if (!ObjectId.isValid(id)) {
    return res.status(400).json({ message: "Invalid event id." });
  }

  const eventId = new ObjectId(id);
  const existing = await eventsCollection.findOne({ _id: eventId });

  if (!existing) {
    return res.status(404).json({ message: "Event not found." });
  }

  if (existing.creatorEmail !== req.user.email) {
    return res
      .status(403)
      .json({ message: "You can only delete events you created." });
  }

  const result = await eventsCollection.deleteOne({ _id: eventId });
  await joinedEventsCollection.deleteMany({ eventId });

  res.send(result);
});

app.post("/upcoming-events/:id/join", verifyToken, async (req, res) => {
  const { id } = req.params;

  if (!ObjectId.isValid(id)) {
    return res.status(400).json({ message: "Invalid event id." });
  }

  const eventId = new ObjectId(id);
  const event = await eventsCollection.findOne({ _id: eventId });

  if (!event) {
    return res.status(404).json({ message: "Event not found." });
  }

  const existingJoin = await joinedEventsCollection.findOne({
    eventId,
    "user.email": req.user.email,
  });

  if (existingJoin) {
    return res.status(409).json({ message: "You have already joined this event." });
  }

  const result = await joinedEventsCollection.insertOne({
    eventId,
    event,
    user: {
      name: req.user.name,
      email: req.user.email,
    },
    joinedAt: new Date(),
  });

  res.status(201).send(result);
});

app.get("/joined-events", verifyToken, async (req, res) => {
  const result = await joinedEventsCollection
    .find({ "user.email": req.user.email })
    .sort({ "event.eventDate": 1 })
    .toArray();

  res.send(result);
});

app.listen(PORT, () => {
  console.log(`Server is running on http://localhost:${PORT}`);
});
