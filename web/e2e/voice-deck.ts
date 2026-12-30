// Made-up cards for the "voice" scenario: made-up people, made-up messages, two voices that do not write alike.
// Nothing here comes from anybody's twin.
const NOTES: [string, string, string][] = [
  ["To a made-up neighbour, about a borrowed ladder", "The ladder is back by the shed. One rung squeaks; it did before, I promise.", "Hello! I just wanted to let you know that I have returned your ladder. Thank you so much for lending it to me!"],
  ["To a made-up friend who is already at the café", "Ten minutes. Order without me.", "So sorry, I am running a tiny bit late! Please do go ahead and order, I will catch up with you!"],
  ["To the made-up group chat, about moving a piano", "Saturday, ten o'clock, one piano, two floors, no lift. Lunch for whoever is still speaking to me.", "Hey everyone! Just a quick reminder that we are moving the piano on Saturday at ten! Lunch is on me!"],
  ["To a made-up landlord, about a leak", "The pipe under the sink is leaking, about a cup an hour. I have turned the water off. Can someone come today?", "Hello! I hope you are having a good week. There seems to be a small leak under the kitchen sink. Could someone take a look when it suits you?"],
  ["To a made-up coach", "He put his face in the water on Tuesday. Two years we have been trying. Thank you.", "Dear Coach, I just wanted to say a big thank you for all your hard work with the kids. We are so grateful!"],
  ["To a made-up customer who has not paid yet", "Invoice 12 is three weeks over. Did it get stuck somewhere on your side, or on mine?", "Dear customer, I am just following up on invoice 12, which appears to be outstanding. Kind regards"],
  ["To the made-up neighbour who feeds the cat", "The key is under the blue pot, not the green one. The green one has a wasp.\n\nShe gets one tin in the morning and half a tin at night. She will tell you it was never this little. She is lying. If she sits in the sink she wants the tap on, just a trickle, and then she will look at it and leave.\n\nThe vet's number is on the fridge, under the magnet that looks like a lemon. We are back on Sunday, late, so keep the key until Monday.", "Hi! Thank you so much for looking after our little princess this week!\n\nThe key is under the blue pot. She has one tin in the morning and half a tin in the evening. She also enjoys a little fresh water from the tap.\n\nThe vet's number is on the fridge, just in case. We will be back late on Sunday evening. Please help yourself to the tomatoes!"],
  ["To a made-up host, about a dinner", "Thank you for asking me. I cannot do Friday. Ask me again in spring?", "Thank you so much for the kind invitation! Unfortunately I have a lot on my plate at the moment!"],
  ["To a made-up colleague, about a talk", "It is good. The story about the lift is the best part and it is on slide twelve. Open with it.", "I really enjoyed your talk! Perhaps the introduction could be a little shorter, if that is all right."],
  ["To a made-up sister, on her birthday", "Happy birthday. You are now older than the sofa. Cake at six.", "Happy birthday to the best sister!! I hope your day is full of love and cake!"],
  ["To a made-up plumber", "Tuesday at nine works. The gate sticks; lift it a little.", "Hello! Tuesday at nine would be absolutely perfect, thank you so much!"],
  ["To a made-up club, about the key", "I have the club key until Thursday. Ring twice if the door is shut.", "Hi all! Just to say that I will be keeping the club key until Thursday, I hope that is okay!"],
];

export const VOICE_DECK = NOTES.map(([to, a, b], k) => ({
  id: `made-up-${k}`,
  to,
  about: `made-up moment ${k}`,
  plain: `A plain draft about made-up moment ${k}.`,
  versions: [
    { voice: "made-up-plain", text: a },
    { voice: "made-up-warm", text: b },
  ],
  teaches: k !== 3,
}));
