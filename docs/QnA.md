# EmberFlow — Q&A

Questions and answers from our discussion on 2026-09-28, about where the
system is used, how routing works, and future scope.

---

## Q1. Where is our system mainly be used??

**Our system is mainly used by companies that run AI chatbots or AI apps for lots of users.** It sits between the user and the AI model.

Some examples:

1. **AI chat assistants** (like ChatGPT-style apps). Many people ask the same or very similar questions, so we can reuse a saved answer instead of asking the AI again.
2. **Customer support bots.** Questions like "how do I reset my password?" repeat all day, so caching saves a lot.
3. **Q&A and help-desk tools.** FAQ-type questions that come up again and again.
4. **Cloud or AI providers with data centres in several regions.** When the AI does have to run, we send the request to the region whose electricity is cleanest right now, as long as the answer still arrives fast enough.

**Why they would use it:**
- Less carbon (CO₂) from AI usage
- Lower cost, because there are fewer AI calls
- Answers stay fast, within the speed limit we set
- Answers stay correct, because Jev checks that a saved answer really fits the new question

**In one line:** anywhere a lot of people ask an AI similar questions, our system saves carbon and money by reusing answers and picking the cleanest data centre.

---

## Q2. Soo for now how many regions/nodes have we considered??

**We use 4 regions (nodes) right now:**

| Node | Where | Grid | Speed (delay) | Why it's there |
|---|---|---|---|---|
| **Edge** | Near the user, India West (IN-WE) | Fairly dirty (~500 g CO₂/kWh) | Fastest | Quick answers, but high carbon |
| **PL** | Poland | Dirtiest (~660, mostly coal) | Medium | Cheapest option, but worst carbon |
| **FR** | France | Cleanest (~55, nuclear) | Slow | Greenest, but has little capacity |
| **TX** | Texas, USA | Medium (~390), cleaner at midday from solar | Slowest | Carbon goes up and down during the day |

**Main idea:** each node is good at one thing and bad at another, so there's no single "always best" choice. That's why our system has to decide for each request.

**Plus the cache:** if a saved answer fits the new question, we don't use any of the 4 nodes. That's the lowest-carbon option.

- In the live chat demo, the carbon numbers for these 4 zones come live from Electricity Maps. In the simulator they are modelled, not measured.
- Node definitions: [sim/regions.py](../sim/regions.py). Live zones: [server/grid.py](../server/grid.py).

---

## Q3. Soo now we are considering that our user is at india west?? right?? and according to it we are routing it too nodes

**Yes.** In the live chat demo the user is treated as being in India West. Edge is the user's local node, and it uses the live IN-WE grid data. From there, each request is either:
- answered from the **cache** (no node used), or
- sent to **Edge, PL, FR or TX**: whichever has the cleanest grid right now and still answers fast enough.

Network delays in the demo, from a user in India ([server/live.py](../server/live.py)):

| Node | Delay |
|---|---|
| Edge | 10 ms |
| PL (Poland) | 130 ms |
| FR (France) | 120 ms |
| TX (Texas) | 230 ms |

**Note:** the simulator ([sim/regions.py](../sim/regions.py)) still uses Europe-style delays (PL 60 ms, TX 140 ms) and gives Edge Europe's time zone (UTC+1). So the demo is set up for India, but the simulator still assumes a user in Europe. This is worth fixing so both match.

---

## Q4. But how are the routing system working rn means, are they taking user's current location and then routing it too nodes or taking their IP ???
*(about current LLM systems like ChatGPT, not ours)*

**Short answer: they route by your IP and network, not your GPS location.**

**How it works, simply:**

1. **Your IP address gives a rough location.** When you open ChatGPT, your request goes out from your IP address. That's enough to tell roughly which country or city you're in.
2. **DNS and "anycast" send you to a nearby entry point.** The website name (like chatgpt.com) points to the closest edge server, often Cloudflare or a similar network, so the first hop is fast.
3. **A load balancer picks the data centre.** From there, the request goes to whichever GPU data centre:
   - is **closest or fastest**
   - has **free capacity** (isn't overloaded)
   - is **allowed** by data rules (for example, EU users' data may have to stay in the EU)
4. **Nobody asks for your real location.** No GPS and no "allow location" pop-up. The IP and network path are enough.

**What they do NOT look at: carbon.**
They care about **speed, capacity and cost**. They don't check whether the data centre's electricity is clean or dirty right now. They also mostly don't reuse answers to similar questions the way our semantic cache does.

**That's the gap our project fills:**

| | Current LLM systems | Our system |
|---|---|---|
| How they pick the region | IP / nearest / least busy | Cleanest grid that still meets the speed limit |
| Carbon checked? | ❌ No | ✅ Yes, live |
| Reuse similar answers? | ❌ Mostly no | ✅ Yes, the cache, checked by Jev |

---

## Q5. Okay soo later on in future scope of our project can we add 5 regions, i.e for india (according to electricity map), and approx. 3 nodes in each regions, and firstly user will enter our domain after that through their IP we will track their location, any when they will prompt simply we will check cache or route to nodes with carbon aware...but before deploying user will simply enter his details first as location (city, state) then we can do cache and routing, and the data for each nodes we will fetch at each 1hr interval from electricity map for that india region nodes, and before deploying whenever we run then??? is this approach possible and good??

**Yes, this approach is possible, and it's a good future-scope plan.** Here's a simple check of each part:

**1. Five India regions ✅ Good**
Electricity Maps has exactly 5 zones for India:
- **IN-NO** (North), **IN-SO** (South), **IN-EA** (East), **IN-WE** (West), **IN-NE** (North-East)

This makes the project more realistic and India-focused. Live data already showed North and South swapping places around midday, so routing will actually change during the day. That makes the project interesting.

**2. Three nodes per region ⚠️ Possible, but know this**
Electricity Maps gives **one carbon number per zone**, so all 3 nodes in IN-SO will have the **same carbon**. Inside a region, nodes will only differ in **speed and how busy they are**.
- So: **pick the region by carbon, then pick the node inside it by load** (the least busy one).
- For a student project, even **1–2 nodes per region** is enough. 3 is fine if you want to show load balancing.

**3. User enters city/state first (before deploying) ✅ Good**
Simple and reliable for testing and demos. Map city → state → zone (e.g. Pune → Maharashtra → IN-WE).

**4. IP-based location (after deploying) ✅ Good**
Use a free IP-location database like **MaxMind GeoLite2**. Keep the manual city/state option as a **backup**, because IP can be wrong (VPN, mobile networks).

**5. Fetch Electricity Maps data every 1 hour ✅ Good**
- Their data updates about every hour anyway, so 1 hour is the right interval.
- 5 zones × 24 = **120 calls a day**, which is well within limits.
- If a fetch fails, use the **last saved value** and mark it "old" or "estimated" (don't pretend it's live).

**6. "What about when we run it before deploying?"**
Simple rule:
- **When the server starts**, fetch all 5 zones right away.
- **Then every 1 hour**, fetch again automatically.
- **Save each reading** to a file, so over time you build real data (which can also replace our guessed/synthetic numbers).

**One small caution:**
Inside India, the delay between regions is small (~20–50 ms), so **carbon will mostly decide the route**, not speed. That's fine for our goal, but make sure capacity (busy nodes) is also counted, so everyone isn't sent to the single cleanest region.

**Overall flow:**
```
User opens site → get location (city/state now, IP later)
→ user sends prompt
→ check cache (Jev verifies) → if good, answer from cache
→ else pick the cleanest India region that meets the speed limit
→ inside that region, pick the least busy node
→ answer + show the CO₂ receipt
```

**Verdict:** the plan is solid and realistic. The only real change: carbon decides the **region**, and load decides the **node**.

---

## Q6. Okay then for applying this project as patent does this approach supports ?? i think we should remove jev later on and calculate a perfect formula for routing to best region according to latency and carbon aware?? any more can be required for it??

**Short answer:** yes, it can support a patent, but **don't remove the cache-checking part.** That's where the new idea is. Routing on its own is already done by others.

**1. What's already out there (hard to patent alone)**
- **Carbon-aware routing** (send work to the cleanest region): Google, Microsoft and many research papers already do this.
- **Semantic caching** (reuse answers to similar questions): tools like GPTCache already do this.

A "perfect formula" for latency + carbon routing alone will probably be seen as **not new enough**.

**2. What's new in our project**
> The cache's "reuse or not" decision **changes with the grid's carbon**. When the grid is dirty, we accept a reused answer more easily. When it's clean, we are stricter. And there's a **guaranteed limit on wrong answers**.

This combination (**checked reuse + carbon + a limit on wrong answers**) is the part that could be patentable.

**3. About removing Jev**
- Jev does **not** do the routing. Routing is already our own formula ([sim/policies.py](../sim/policies.py)).
- Jev only answers one question: **"is this cached answer correct for the new question?"**
- If you remove it with nothing in its place, you lose the new part, and wrong cached answers go up.

**Better plan:** replace Jev with **our own checker**, for example a small open-source model trained to score "does this answer fit this question?". Then:
- we don't depend on a third-party company (better for a patent),
- it's cheaper and faster,
- the core idea stays.

**4. The routing formula (we already have one)**
For each request, pick the option with the **lowest score**:
```
score = carbon + cost + (penalty if too slow) + (penalty if the node is busy)
```
It already adjusts itself: if we're often too slow, the speed penalty grows automatically.

**5. What else a patent would need**
1. **A clear flow diagram** of the whole system: location → cache check → carbon-aware decision → region → node.
2. **Our own verifier model** in place of Jev.
3. **Capacity/load handling**, so everyone isn't sent to the one clean region.
4. **Carbon forecasting** (optional, but strong): predict the next few hours, not just use the current value.
5. **Real results:** how much CO₂ we saved compared with normal routing, while keeping speed and correctness.
6. **A prior-art search**, to check the idea isn't already patented (Google Patents, and Indian patents on IP India).
7. **Talk to your college IPR cell or a patent attorney** before publishing a paper. Publishing first can block the patent.

**In one line:** keep the cache checker (just make it our own), keep our routing formula, add load handling and forecasting, and the combination is what we patent.
