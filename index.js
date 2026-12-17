import express from "express";
import "dotenv/config";
import cors from "cors";
import { MongoClient, ObjectId } from "mongodb";
import { createRemoteJWKSet, jwtVerify } from "jose";

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 8000;
const CLIENT_URL = (process.env.CLIENT_URL || "http://localhost:3000").replace(
  /\/$/,
  "",
);

const client = new MongoClient(process.env.MONGODB_URI);

try {
  await client.connect();
  console.log("You successfully connected to MongoDB!");
} catch (error) {
  console.error("Could not connect to MongoDB", error);
  process.exit(1);
}

const db = client.db("social-rise");
const events = db.collection("events");
const joinedEvents = db.collection("joinedEvents");

const JWKS = createRemoteJWKSet(new URL(`${CLIENT_URL}/api/auth/jwks`));

const EVENT_FIELDS = [
  "title",
  "description",
  "eventType",
  "thumbnailImageUrl",
  "location",
  "eventDate",
];

const todayString = () => new Date().toLocaleDateString("en-CA");

function isFutureDate(value) {
  if (typeof value !== "string" || !value.trim()) return false;

  const date = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(date)) return date > todayString();

  const parsed = new Date(date);
  return !Number.isNaN(parsed.getTime()) && parsed.getTime() > Date.now();
}

function validateEvent(body = {}) {
  const values = {};

  for (const field of EVENT_FIELDS) {
    const value = typeof body[field] === "string" ? body[field].trim() : "";
    if (!value) return { error: "All event fields are required." };
    values[field] = value;
  }

  let thumbnailUrl;
  try {
    thumbnailUrl = new URL(values.thumbnailImageUrl);
  } catch {
    return { error: "Please provide a valid thumbnail image URL." };
  }

  if (thumbnailUrl.protocol !== "http:" && thumbnailUrl.protocol !== "https:") {
    return { error: "Thumbnail image URL must start with http:// or https://." };
  }

  if (!isFutureDate(values.eventDate)) {
    return { error: "Event date must be in the future." };
  }

  return { values };
}

const verifyToken = async (req, res, next) => {
  const token = req.headers.authorization?.replace("Bearer ", "").trim();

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
      id: String(payload.sub ?? ""),
      name: typeof payload.name === "string" ? payload.name : "",
      email,
    };

    next();
  } catch {
    res
      .status(401)
      .json({ message: "Your session has expired. Please log in again." });
  }
};

function toEventId(id) {
  return ObjectId.isValid(id) ? new ObjectId(id) : null;
}

async function findEvent(req, res) {
  const eventId = toEventId(req.params.id);

  if (!eventId) {
    res.status(400).json({ message: "Invalid event id." });
    return null;
  }

  const event = await events.findOne({ _id: eventId });

  if (!event) {
    res.status(404).json({ message: "Event not found." });
    return null;
  }

  return { eventId, event };
}

async function findOwnedEvent(req, res, action) {
  const found = await findEvent(req, res);
  if (!found) return null;

  if (found.event.creatorEmail !== req.user.email) {
    res
      .status(403)
      .json({ message: `You can only ${action} events you created.` });
    return null;
  }

  return found;
}

app.get("/", (req, res) => {
  res.send("Social Rise API is running.");
});

app.post("/create-event", verifyToken, async (req, res) => {
  const { values, error } = validateEvent(req.body);
  if (error) return res.status(400).json({ message: error });

  const event = {
    ...values,
    creatorEmail: req.user.email,
    creatorName: req.user.name,
    createdAt: new Date(),
  };

  const result = await events.insertOne(event);
  res.status(201).send({ ...result, event: { _id: result.insertedId, ...event } });
});

app.get("/upcoming-events", async (req, res) => {
  const result = await events
    .find({ eventDate: { $gte: todayString() } })
    .sort({ eventDate: 1 })
    .toArray();

  res.send(result);
});

app.get("/recent-upcoming-events", async (req, res) => {
  const result = await events
    .find({ eventDate: { $gte: todayString() } })
    .sort({ eventDate: 1 })
    .limit(6)
    .toArray();

  res.send(result);
});

app.get("/upcoming-events/:id", async (req, res) => {
  const found = await findEvent(req, res);
  if (found) res.send(found.event);
});

app.get("/my-events", verifyToken, async (req, res) => {
  const result = await events
    .find({ creatorEmail: req.user.email })
    .sort({ eventDate: 1 })
    .toArray();

  res.send(result);
});

app.patch("/upcoming-events/:id", verifyToken, async (req, res) => {
  const found = await findOwnedEvent(req, res, "update");
  if (!found) return;

  const { values, error } = validateEvent(req.body);
  if (error) return res.status(400).json({ message: error });

  const result = await events.updateOne(
    { _id: found.eventId },
    { $set: values },
  );

  res.send({ ...result, event: { ...found.event, ...values } });
});

app.delete("/upcoming-events/:id", verifyToken, async (req, res) => {
  const found = await findOwnedEvent(req, res, "delete");
  if (!found) return;

  const result = await events.deleteOne({ _id: found.eventId });
  await joinedEvents.deleteMany({ eventId: found.eventId });

  res.send(result);
});

app.post("/upcoming-events/:id/join", verifyToken, async (req, res) => {
  const found = await findEvent(req, res);
  if (!found) return;

  const alreadyJoined = await joinedEvents.findOne({
    eventId: found.eventId,
    "user.email": req.user.email,
  });

  if (alreadyJoined) {
    return res.status(409).json({ message: "You have already joined this event." });
  }

  const result = await joinedEvents.insertOne({
    eventId: found.eventId,
    event: found.event,
    user: { name: req.user.name, email: req.user.email },
    joinedAt: new Date(),
  });

  res.status(201).send(result);
});

app.get("/joined-events", verifyToken, async (req, res) => {
  const result = await joinedEvents
    .find({ "user.email": req.user.email })
    .sort({ "event.eventDate": 1 })
    .toArray();

  res.send(result);
});

app.listen(PORT, () => {
  console.log(`Server is running on http://localhost:${PORT}`);
});
