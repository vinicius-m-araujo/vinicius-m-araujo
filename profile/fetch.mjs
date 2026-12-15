import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const configPath = path.join(__dirname, "config.json");
const outDir = path.join(__dirname, "data");
const outPath = path.join(outDir, "github.json");

const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
const token = process.env.GITHUB_TOKEN?.trim();

if (!token) {
  console.log("GITHUB_TOKEN is not set; skipping fetch (cards will use sample data).");
  process.exit(0);
}

const QUERY = `
query ProfileStats($login: String!, $after: String) {
  user(login: $login) {
    login
    followers {
      totalCount
    }
    contributionsCollection {
      totalCommitContributions
      totalPullRequestContributions
      totalIssueContributions
      restrictedContributionsCount
      contributionCalendar {
        totalContributions
        weeks {
          contributionDays {
            date
            weekday
            contributionCount
          }
        }
      }
    }
    repositories(
      first: 100
      after: $after
      ownerAffiliations: OWNER
      isFork: false
      orderBy: { field: UPDATED_AT, direction: DESC }
    ) {
      totalCount
      pageInfo {
        hasNextPage
        endCursor
      }
      nodes {
        stargazerCount
        languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
          edges {
            size
            node {
              name
              color
            }
          }
        }
      }
    }
  }
}
`;

async function graphql(variables) {
  const response = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "User-Agent": "vinicius-m-araujo-profile-cards",
    },
    body: JSON.stringify({ query: QUERY, variables }),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`GitHub GraphQL error ${response.status}: ${body}`);
  }

  const payload = await response.json();
  if (payload.errors?.length) {
    throw new Error(`GitHub GraphQL errors: ${JSON.stringify(payload.errors)}`);
  }
  return payload.data.user;
}

function computeStreaks(days) {
  let longestCount = 0;
  let longestStart = null;
  let longestEnd = null;

  let runCount = 0;
  let runStart = null;

  for (const day of days) {
    if (day.contributionCount > 0) {
      if (runCount === 0) runStart = day.date;
      runCount += 1;
      if (runCount >= longestCount) {
        longestCount = runCount;
        longestStart = runStart;
        longestEnd = day.date;
      }
    } else {
      runCount = 0;
      runStart = null;
    }
  }

  // Current streak: count backwards from today (allow today=0 if yesterday > 0)
  let currentCount = 0;
  let currentStart = null;
  let currentEnd = null;
  let idx = days.length - 1;
  if (idx >= 0 && days[idx].contributionCount === 0) {
    idx -= 1;
  }
  while (idx >= 0 && days[idx].contributionCount > 0) {
    if (currentCount === 0) currentEnd = days[idx].date;
    currentStart = days[idx].date;
    currentCount += 1;
    idx -= 1;
  }

  return {
    current: { count: currentCount, start: currentStart, end: currentEnd },
    longest: { count: longestCount, start: longestStart, end: longestEnd },
  };
}

async function main() {
  const login = config.username;
  let after = null;
  let userSnapshot = null;
  const repoNodes = [];

  do {
    const user = await graphql({ login, after });
    if (!user) {
      throw new Error(`GitHub user "${login}" not found.`);
    }
    if (!userSnapshot) {
      userSnapshot = user;
    }
    repoNodes.push(...user.repositories.nodes);
    after = user.repositories.pageInfo.hasNextPage
      ? user.repositories.pageInfo.endCursor
      : null;
  } while (after);

  const stars = repoNodes.reduce((sum, repo) => sum + (repo.stargazerCount || 0), 0);

  const languageMap = new Map();
  for (const repo of repoNodes) {
    for (const edge of repo.languages?.edges || []) {
      const name = edge.node?.name;
      if (!name) continue;
      const prev = languageMap.get(name) || { name, size: 0, color: edge.node.color };
      prev.size += edge.size || 0;
      languageMap.set(name, prev);
    }
  }

  const totalBytes = [...languageMap.values()].reduce((sum, l) => sum + l.size, 0);
  const languages = [...languageMap.values()]
    .sort((a, b) => b.size - a.size)
    .slice(0, 6)
    .map((l) => ({
      name: l.name,
      size: l.size,
      percent: totalBytes > 0 ? Math.round((l.size / totalBytes) * 1000) / 10 : 0,
    }));

  const contrib = userSnapshot.contributionsCollection;
  const weeks = contrib.contributionCalendar.weeks || [];
  const days = weeks.flatMap((w) => w.contributionDays || []);
  const streaks = computeStreaks(days);

  const result = {
    fetchedAt: new Date().toISOString(),
    username: userSnapshot.login,
    stats: {
      commits:
        (contrib.totalCommitContributions || 0) +
        (contrib.restrictedContributionsCount || 0),
      pullRequests: contrib.totalPullRequestContributions || 0,
      issues: contrib.totalIssueContributions || 0,
      stars,
      repos: userSnapshot.repositories.totalCount || repoNodes.length,
      followers: userSnapshot.followers.totalCount || 0,
    },
    languages,
    calendar: {
      totalContributions: contrib.contributionCalendar.totalContributions || 0,
      weeks: weeks.map((w) =>
        (w.contributionDays || []).map((d) => ({
          date: d.date,
          weekday: d.weekday,
          count: d.contributionCount,
        }))
      ),
      currentStreak: streaks.current,
      longestStreak: streaks.longest,
    },
  };

  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(outPath, `${JSON.stringify(result, null, 2)}\n`, "utf8");
  console.log(`Saved GitHub data for ${login} to ${path.relative(rootDir, outPath)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
