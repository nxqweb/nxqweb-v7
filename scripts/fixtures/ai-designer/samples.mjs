// Three made-up businesses with the answers the AI designer gives for them. Written by Claude in place of the paid AI (2026-12-25): the pretend AI in the tests, the screenshots and the owner's samples all use
// these, so the free path runs the very same steps as the real one. Every fact in a design has to come from `facts`; test-ai-designer.mjs checks that.
const recipe = (ground, finish, shape, way, logo, mode, colors, rest) => ({ ground, finish, shape, way, logo, mode, colors, seed: 12, angle: 0, size: 1, speed: 0.6, light: 120, contrast: 0.8, amount: 3, big: 0.4, many: 0.4, pop: 0.4, solid: 0.6, soft: 0.3, turn: 0.4, ...rest });
const look = (background, opening, services, fonts, corners, logo_spot, order, logo_size = "medium") => ({ recipe: background, opening, services, fonts, corners, logo_size, logo_spot, order });
const at = (kind, form, tone, page, after, title, intro, rest) => ({ kind, look: form, tone, page, after, title, intro, ...rest });

export const oysters = {
  facts: {
    name: "Low Tide Oyster Cart", type: "Raw bar for events", area: "Tomales Bay and the North Bay, California", brandColor: "",
    services: ["Wedding raw bar", "Backyard shuck", "Restaurant pop-up"], goals: "Get wedding and party bookings for spring.",
    words: "We roll a wooden cart to your party and shuck oysters right in front of people. My brother Teo farms them in Tomales Bay, I pick them up the same morning. Lemon, mignonette, my grandma's hot sauce, that's it. Sixty oysters minimum. $4 an oyster, plus $150 for the cart and me. Guests always end up standing around the cart talking, that's the best part. I hate those fancy catering websites with the white plates.",
    likes: "A little seafood shack site with rough paper and big hand lettering. Not shiny.",
  },
  questions: [{ question: "How long do you usually stay at a party?", hint: "Two hours, longer if people keep eating." }, { question: "What do you need from the host?", hint: "A flat spot and a power plug." }],
  answers: ["Two hours of shucking. We bring our own ice.", "A flat spot the size of a dining table and some shade."],
  designs: [
    {
      name: "Morning on the bay", idea: "Your day starts on Tomales Bay, so the page does too: low fog, quiet water, and your logo stamped like the lid of a crate.",
      look: look(recipe("hills", "paper", "drop", "fall", "pressed", "light", ["#e9e4d6", "#a9bdb9", "#5f8a8b", "#1f3b45"], { seed: 41, angle: -8, size: 0.7, many: 0.25, big: 0.25, light: 300, soft: 0.6 }), "type", "list", "crafted", "sharp", "header", ["about", "services", "trust", "reviews", "links"]),
      copy: {
        eyebrow: "Raw bar on wheels, Tomales Bay", headline: "Out of the bay at dawn. Shucked at your party.", subheadline: "Teo farms the oysters. We pick them up that same morning, roll a wooden cart into your yard and open them one by one in front of your guests.",
        services: [{ name: "Wedding raw bar", text: "The cart stands where your guests are. We shuck for two hours while the photos run long and nobody minds." }, { name: "Backyard shuck", text: "A flat spot, some shade and hungry friends. We bring the oysters, the ice and the knives." }, { name: "Restaurant pop-up", text: "One night, one cart, on your floor or your sidewalk. Your kitchen cooks and we open oysters." }],
        strengths: ["Picked up from Teo the same morning", "Shucked in front of your guests", "Lemon, mignonette and grandma's hot sauce"],
        about: "It is two of us and a wooden cart. My brother Teo farms oysters in Tomales Bay and I drive out in the morning to get them. No white plates and no speeches. People come for an oyster, then stay around the cart and talk. That is the best part of the job.",
        homeServicesHeading: "Where the cart goes", homeServicesIntro: "Three kinds of parties. The oysters are the same at all of them.", servicesHeading: "Weddings, backyards and one-night pop-ups", servicesIntro: "Pick the one that sounds like your party. The cart fits all three.", button: "Ask for a date", closing_heading: "Spring weekends on the bay", closing_text: "Send us your date and your town. If the cart is free, it is yours.", aboutHeading: "Teo farms. I shuck.", contactHeading: "Tell us the date and the tide", contactIntro: "Say when, where and about how many people. We will tell you how many oysters that takes.",
      },
      sections: [
        at("numbers", "strip", "bare", "home", "opening", "What it takes", "", { items: [{ value: "60", label: "oysters at least" }, { value: "$4", label: "for each oyster" }, { value: "$150", label: "for the cart and the shucker" }] }),
        at("steps", "path", "calm", "home", "services", "One day, from the bay to your yard", "", { items: [{ title: "Dawn, Tomales Bay", text: "Teo pulls the oysters. They go on ice while the water is still flat." }, { title: "Midday, your place", text: "We need a flat spot the size of a dining table and some shade. The ice comes with us." }, { title: "The next two hours", text: "We shuck, your guests eat, and a crowd forms around the cart." }] }),
        at("included", "ticks", "calm", "home", "trust", "On the cart", "", { items: ["Oysters from Teo's farm", "Our own ice", "Cut lemon", "Mignonette", "Grandma's hot sauce", "Somebody who knows how to shuck"] }),
        at("questions", "open", "calm", "services", "services", "Before you book", "", { items: [{ question: "How many oysters do we need?", answer: "Sixty is the smallest order. Tell us your guest count and we will suggest a number." }, { question: "What does our yard need?", answer: "A flat spot the size of a dining table, with shade. That is all." }] }),
      ],
    },
    {
      name: "Inside the shell", idea: "Look closely at an oyster shell and it is silver, green and pink at once. This one is dark and glossy, made for evening weddings.",
      look: look(recipe("scales", "glass", "ring", "rise", "rings", "dark", ["#10201f", "#28443f", "#8fae9f", "#f0c9b4"], { seed: 77, angle: 24, size: 1.3, many: 0.3, big: 0.3, light: 45, contrast: 0.95 }), "centered", "cards", "classic", "round", "centered", ["services", "trust", "about", "links", "reviews"]),
      copy: {
        eyebrow: "Oysters for weddings and long tables", headline: "The loudest corner of your wedding is an oyster cart.", subheadline: "Guests drift over for one oyster and are still there an hour later. We shuck for two hours, with lemon, mignonette and a hot sauce that runs in the family.",
        services: [{ name: "Wedding raw bar", text: "Between the vows and dinner, when everyone is hungry and holding a glass. We open oysters as they are eaten." }, { name: "Backyard shuck", text: "Birthdays, reunions, a warm evening for no reason. We roll the cart in and start opening." }, { name: "Restaurant pop-up", text: "We bring the bay to your dining room for a night and leave the stove to you." }],
        strengths: ["Oysters opened as they are eaten", "One farm, and it is my brother's", "Two hours of shucking at every party"],
        about: "Every oyster on the cart comes from my brother Teo in Tomales Bay. I collect them on the morning of your party and open them myself. The hot sauce is my grandma's. I never wanted a catering company with white plates, just a cart people like to stand around.",
        homeServicesHeading: "Three ways to have us", homeServicesIntro: "At a wedding, in your yard, or for one night in your restaurant.", servicesHeading: "What we do with a cart and a knife", servicesIntro: "Two hours of shucking each time. Only the company changes.", button: "Save my date", closing_heading: "Who is hungry before dinner?", closing_text: "Everybody. Tell us your date and we will keep them busy until the first course.", aboutHeading: "A brother, a bay and a cart", contactHeading: "Save your date", contactIntro: "Tell us the day, the town and how many guests you expect.",
      },
      sections: [
        at("words", "big", "bare", "home", "opening", "", "", { text: "Guests always end up standing around the cart, talking. That is the best part.", by: "The one with the shucking knife" }),
        at("prices", "board", "calm", "home", "services", "Plain numbers", "No packages to compare. Count your oysters and add the cart.", { items: [{ name: "Oysters", price: "$4 each", note: "Sixty or more" }, { name: "The cart and me", price: "$150", note: "Two hours of shucking, ice included" }] }),
        at("menu", "card", "calm", "home", "trust", "On ice", "", { groups: [{ name: "From Tomales Bay", items: [{ name: "Teo's oysters", note: "Picked up on the morning of your party" }] }, { name: "On top", items: [{ name: "Lemon" }, { name: "Mignonette" }, { name: "Grandma's hot sauce" }] }] }),
        at("steps", "row", "calm", "services", "services", "What we need from you", "", { items: [{ title: "A flat spot", text: "About as big as a dining table." }, { title: "Some shade", text: "Oysters like it cold and so do we. We bring the ice." }, { title: "A head count", text: "It tells us how many oysters to pick up from Teo." }] }),
      ],
    },
    {
      name: "The loud shack", idea: "You like rough paper and big lettering, and you want no white plates. So this one is a hand-printed shack poster in hot sauce red.",
      look: look(recipe("halftone", "matte", "star", "drift", "pieces", "light", ["#f6e9cf", "#f0b99a", "#d8432b", "#20303a"], { seed: 8, angle: 62, size: 1.6, many: 0.35, big: 0.5, light: 200, solid: 0.9 }), "block", "cards", "strong", "soft", "header_panel", ["trust", "about", "services", "reviews", "links"], "large"),
      copy: {
        eyebrow: "Wooden cart. Cold oysters. Hot sauce.", headline: "Sixty oysters and nowhere to sit.", subheadline: "We park a wooden cart in the middle of your party and shuck until the ice is empty. Lemon, mignonette and grandma's hot sauce. That's it.",
        services: [{ name: "Wedding raw bar", text: "Your aunt will try her first oyster at our cart. Somebody will film it." }, { name: "Backyard shuck", text: "You bring the friends and a bit of shade. We bring everything that goes on ice." }, { name: "Restaurant pop-up", text: "Give us a corner for a night. We make the noise, you keep the bar." }],
        strengths: ["$4 an oyster, no menu to study", "Grandma's hot sauce on every cart", "Farmed by Teo in Tomales Bay"],
        about: "Fancy catering has white plates. We have a wooden cart, a bucket of ice and a very good hot sauce. Teo farms the oysters in Tomales Bay, I fetch them in the morning and we open them where everyone can see. Come stand around it.",
        homeServicesHeading: "Pick your party", homeServicesIntro: "Big, small or on a restaurant floor. Bring napkins.", servicesHeading: "Cart for hire", servicesIntro: "We roll in, we shuck, we roll out.", button: "Get the cart", closing_heading: "Got a date? Got a yard?", closing_text: "Then all that is missing is a wooden cart full of oysters.", aboutHeading: "No white plates", contactHeading: "Get the cart", contactIntro: "Date, town, number of hungry people. Go.",
      },
      sections: [
        at("prices", "tags", "bare", "home", "opening", "What it costs", "", { items: [{ name: "One oyster", price: "$4" }, { name: "Cart and shucker", price: "$150" }, { name: "Smallest order", price: "60 oysters" }] }),
        at("included", "split", "strong", "home", "about", "What rolls in with us", "", { items: ["A wooden cart", "Oysters from that morning", "All the ice", "Lemon and mignonette", "Grandma's hot sauce"] }),
        at("places", "chips", "bare", "home", "services", "Where we roll", "", { items: ["Tomales Bay", "The North Bay"] }),
        at("questions", "fold", "calm", "services", "services", "People ask", "", { items: [{ question: "Do you need power?", answer: "Just a flat spot the size of a dining table and some shade. Ice comes with us." }, { question: "How long do you stay?", answer: "Two hours of shucking." }] }),
      ],
    },
  ],
  wish: "Can the red be more of a deep brick, and say that we bring our own ice right in the opening?",
};

export const chairs = {
  facts: {
    name: "Juniper & Thread", type: "Upholstery workshop", area: "Asheville, North Carolina", brandColor: "#2f4a3a",
    services: ["Chair recovering", "Sofa rebuilds", "Window seat cushions"], goals: "People should send a photo of their chair instead of calling.",
    words: "I recover old chairs, mostly ones that belonged to somebody's parents. I take them down to the frame, fix the joints, retie the springs by hand, then new horsehair and fabric. A dining chair is from $180, an armchair from $640. It takes about six weeks because it's only me, Ines, and I do one chair at a time. I find things inside them, coins, a love letter once. I keep a jar. People can come feel the fabrics on Thursdays, I have around 300 swatches.",
    likes: "Quiet sites with lots of room, old textile books, not cute.",
  },
  questions: [{ question: "What should people send you first?", hint: "A photo from the front and one of the worst spot." }],
  answers: ["One photo from the front, one from underneath. I answer with a price range."],
  designs: [{
    name: "Under the fabric", idea: "Your work happens where nobody looks: linen, webbing, tacks. The background is woven in your green, and the page is as quiet as your workshop.",
    look: look(recipe("weave", "satin", "strand", "drift", "frost", "light", ["#e8e2d4", "#c3bfa4", "#7d8c6c", "#2f4a3a"], { seed: 63, angle: 34, size: 2.2, many: 0.22, big: 0.5, light: 330, contrast: 0.5, speed: 0.4 }), "split", "list", "classic", "sharp", "bar_center", ["services", "about", "trust", "reviews", "links"], "small"),
    copy: {
      eyebrow: "Upholstery workshop in Asheville", headline: "Your mother's chair has another forty years in it.", subheadline: "Ines takes it down to the frame, fixes the joints, reties the springs by hand and covers it in a fabric you have touched first.",
      services: [{ name: "Chair recovering", text: "Dining chairs and armchairs, taken down to bare wood and built up again with horsehair and new fabric." }, { name: "Sofa rebuilds", text: "The same work, only longer. Springs, joints and stuffing first, then the fabric." }, { name: "Window seat cushions", text: "Cut to the window you have, in one of the fabrics you can come and feel." }],
      strengths: ["Springs retied by hand", "One chair at a time", "Around 300 fabrics to touch"],
      about: "Most chairs that come here belonged to somebody's parents. I work alone and on one chair at a time, so it takes about six weeks. Inside them I find coins, buttons and once a love letter. Whatever turns up goes in a jar, and you get it back with your chair.",
      homeServicesHeading: "What comes through the door", homeServicesIntro: "Mostly chairs that somebody grew up with.", servicesHeading: "Down to the frame, then back up", servicesIntro: "The order never changes: bare wood first, fabric last.", button: "Send two photos", closing_heading: "Is it worth saving?", closing_text: "Usually, yes. Take a photo from the front and one from underneath, and I will tell you.", aboutHeading: "Ines, a jar and a lot of tacks", contactHeading: "Send two photos of your chair", contactIntro: "One from the front, one from underneath. You get a price range back.",
    },
    sections: [
      at("steps", "zigzag", "calm", "home", "services", "What happens to your chair", "About six weeks from the first tack out to the last tack in.", { items: [{ title: "Bare", text: "Old fabric, old stuffing and every tack comes out, until only the frame is left." }, { title: "Tight", text: "Loose joints are fixed. The springs are tied again by hand, one knot after the other." }, { title: "Soft", text: "New horsehair goes in and is stitched into shape." }, { title: "Yours", text: "The fabric you picked goes on last." }] }),
      at("prices", "list", "calm", "home", "about", "Where prices start", "The photo tells me most of it. The rest I see once the fabric is off.", { items: [{ name: "Dining chair", price: "from $180" }, { name: "Armchair", price: "from $640" }] }),
      at("hours", "band", "bare", "home", "trust", "Come feel the fabrics", "", { items: [{ days: "Thursdays", hours: "Around 300 swatches on the table" }] }),
      at("story", "moments", "calm", "about", "about", "Found inside chairs", "", { items: [{ when: "Often", text: "Coins that slid down the side and stayed there." }, { when: "Once", text: "A love letter. It went into the jar with everything else." }] }),
    ],
  }],
  wish: "Please take out the part about the love letter, a customer might recognize it.",
};

export const driving = {
  facts: {
    name: "Third Gear", type: "Driving school for nervous adults", area: "Duluth, Minnesota", brandColor: "",
    services: ["First drive", "Winter driving", "Stick shift", "Highway practice"], goals: "Adults who are embarrassed should feel okay writing to me.",
    words: "I teach adults who never learned or who stopped after a crash. Average student is 41. I used to drive a city bus for 19 years so nothing scares me. We start in the empty ferry parking lot at 6 in the morning when nobody is watching. Lessons are 90 minutes, $95. No yelling, I have a second brake. In January we go slide around on purpose on the frozen lot so you know what it feels like. My name is Walt.",
    likes: "I like road signs and old subway maps. Big type, easy to read.",
  },
  questions: [],
  answers: [],
  designs: [{
    name: "Six in the morning", idea: "An empty lot, headlights, snow in the air. The page is the calm hour when your students learn, with road sign yellow for the things that matter.",
    look: look(recipe("beams", "velvet", "dot", "fall", "window", "dark", ["#141b26", "#2b3a4f", "#5f7c97", "#ffcf3f"], { seed: 29, angle: -36, size: 1.1, many: 0.5, big: 0.2, light: 260, soft: 0.7, speed: 0.5 }), "type", "list", "sharp", "round", "bar_right", ["trust", "services", "about", "links", "reviews"], "large"),
    copy: {
      eyebrow: "Driving lessons for grown-ups, Duluth", headline: "Nobody is watching at six in the morning.", subheadline: "Walt teaches adults who never learned to drive, or who stopped after a crash. You start in the empty ferry parking lot, with a second brake on his side.",
      services: [{ name: "First drive", text: "Seat, mirrors, one slow lap around the empty lot. That can be the whole first lesson." }, { name: "Winter driving", text: "In January we slide around the frozen lot on purpose, so you know the feeling before it surprises you." }, { name: "Stick shift", text: "Stall it as often as you need to. The lot is big and nobody is behind you." }, { name: "Highway practice", text: "The on-ramp, the merge and the exit, again and again, until your shoulders come down." }],
      strengths: ["No yelling, ever", "A second brake on Walt's side", "19 years at the wheel of a city bus"],
      about: "I drove a city bus for 19 years, so nothing you do in a parking lot will scare me. The average student is 41. Some never learned, some stopped after a crash. We start at 6 in the morning when the ferry lot is empty, and we go as slowly as you want.",
      homeServicesHeading: "Pick where you want to start", homeServicesIntro: "Most people begin with one slow lap and take it from there.", servicesHeading: "Four kinds of lessons", servicesIntro: "Each one is 90 minutes and costs $95.", button: "Write to Walt", closing_heading: "The lot is empty tomorrow, too", closing_text: "Send Walt a few lines. You do not have to explain why you never learned.", aboutHeading: "Hi, I'm Walt", contactHeading: "Write to Walt", contactIntro: "Say how long it has been, or that you never drove at all. Both are normal here.",
    },
    sections: [
      at("numbers", "tall", "bare", "home", "opening", "One lesson", "", { items: [{ value: "90", label: "minutes, just you and Walt" }, { value: "$95", label: "for each lesson" }, { value: "6 am", label: "in the empty ferry lot" }] }),
      at("questions", "fold", "calm", "home", "services", "Things people whisper on the phone", "", { items: [{ question: "Am I too old for this?", answer: "The average student is 41, so no." }, { question: "I had a crash. Can I still do this?", answer: "Many of my students stopped after a crash. We start in an empty lot and stay there as long as you like." }, { question: "What if I do something wrong?", answer: "I have a second brake. I will use it, and then we try again." }] }),
      at("words", "side", "strong", "home", "about", "", "", { text: "In January we go sliding on purpose, so you know what it feels like.", by: "Walt" }),
      at("steps", "path", "calm", "services", "services", "How far we go", "", { items: [{ title: "The empty lot", text: "Until the car feels boring." }, { title: "Quiet streets", text: "Stop signs, parked cars, a left turn or two." }, { title: "The highway", text: "Only when you say so." }] }),
    ],
  }],
  wish: "Make the text a bit less sad, some people just grew up in a big city.",
};

export const SAMPLES = Object.freeze({ oysters, chairs, driving });
export const factsOf = ({ facts, questions, answers }) => ({ ...facts, answers: questions.map((q, i) => ({ question: q.question, answer: answers[i] })) });
