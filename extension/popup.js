let extractedData = null;

function formatBettingData(data) {
  if (!data || !data.players || data.players.length === 0) {
    return 'No betting data found';
  }

  let output = '';

  data.players.forEach((player, index) => {
    output += `${player.name}\n`;
    output += '─'.repeat(60) + '\n';

    player.bets.forEach(bet => {
      const betDisplay = `${bet.type} ${bet.threshold}`.padEnd(20);
      output += `  ${betDisplay} ${bet.odds.toFixed(2)}\n`;
    });

    if (index < data.players.length - 1) {
      output += '\n';
    }
  });

  return output;
}

document.addEventListener('DOMContentLoaded', () => {
  const extractBtn = document.getElementById('extractBtn');
  const copyBtn = document.getElementById('copyBtn');
  const output = document.getElementById('output');
  const status = document.getElementById('status');

  extractBtn.addEventListener('click', extractOdds);
  copyBtn.addEventListener('click', copyToClipboard);
});

async function extractOdds() {
  const extractBtn = document.getElementById('extractBtn');
  const copyBtn = document.getElementById('copyBtn');
  const output = document.getElementById('output');
  const status = document.getElementById('status');

  extractBtn.disabled = true;
  extractBtn.textContent = 'Extracting...';

  showStatus('Scrolling through page to load all content...', 'info');

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: scrollToLoadAll,
    });

    await new Promise(resolve => setTimeout(resolve, 1000));

    showStatus('Extracting betting data...', 'info');

    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: extractBettingData,
    });

    if (results && results[0] && results[0].result) {
      extractedData = results[0].result;

      if (extractedData.total_bets && extractedData.total_bets > 0) {
        output.textContent = formatBettingData(extractedData);
        copyBtn.disabled = false;
        showStatus(`Successfully extracted ${extractedData.total_bets} bets for ${extractedData.total_players} players!`, 'success');
      } else {
        output.textContent = 'No betting data found on this page';
        showStatus('No betting data found on this page', 'error');
      }
    } else {
      showStatus('Failed to extract data from page', 'error');
      output.textContent = '';
    }
  } catch (error) {
    showStatus('Error: ' + error.message, 'error');
    output.textContent = '';
    console.error('Extraction error:', error);
  } finally {
    extractBtn.disabled = false;
    extractBtn.textContent = 'Extract Odds';
  }
}

function scrollToLoadAll() {
  return new Promise((resolve) => {
    let totalHeight = 0;
    const distance = 500;
    const scrollDelay = 200;

    const timer = setInterval(() => {
      const scrollHeight = document.body.scrollHeight;
      window.scrollBy(0, distance);
      totalHeight += distance;

      if (totalHeight >= scrollHeight) {
        clearInterval(timer);
        window.scrollTo(0, 0);
        setTimeout(resolve, 500);
      }
    }, scrollDelay);
  });
}

function extractBettingData() {
  const players = [];
  const allBets = [];

  function extractText(element) {
    return element ? element.textContent.trim() : '';
  }

  function isValidOdds(odds) {
    return !isNaN(odds) && odds >= 1.01 && odds <= 50;
  }

  function isVisibleElement(element) {
    if (!element.offsetParent && element.offsetWidth === 0 && element.offsetHeight === 0) {
      return false;
    }
    const style = window.getComputedStyle(element);
    return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
  }

  function findPlayerName(element) {
    let current = element;
    let attempts = 0;

    while (current && attempts < 20) {
      const parent = current.parentElement;
      if (!parent) break;

      const siblings = Array.from(parent.children);
      const currentIndex = siblings.indexOf(current);

      for (let i = currentIndex - 1; i >= 0; i--) {
        const sibling = siblings[i];
        const text = extractText(sibling);

        if (text &&
            text.length > 0 &&
            text.length < 30 &&
            !text.match(/\d+\.\d{2}/) &&
            !text.match(/^(Over|Under|Map|Total|Match|Headshots)/i) &&
            text.match(/^[a-zA-Z0-9]+$/)) {
          return text;
        }
      }

      const textNodes = Array.from(parent.childNodes).filter(node =>
        node.nodeType === Node.TEXT_NODE && node.textContent.trim()
      );

      for (let node of textNodes) {
        const text = node.textContent.trim();
        if (text.length > 0 &&
            text.length < 30 &&
            !text.match(/\d+\.\d{2}/) &&
            !text.match(/^(Over|Under|Map|Total|Match|Headshots)/i) &&
            text.match(/^[a-zA-Z0-9]+$/)) {
          return text;
        }
      }

      current = parent;
      attempts++;
    }

    return null;
  }

  function parseBetText(text) {
    const normalizedText = text.replace(/\s+/g, ' ').trim();

    const patterns = [
      /^(Over|Under)\s+(\d+\.?\d*)\s+(\d+\.\d{2})$/i,
      /^(Over|Under)\s*(\d+\.?\d*)(\d+\.\d{2})$/i,
      /^(Over|Under)(\d+\.?\d*)\s*(\d+\.\d{2})$/i,
    ];

    for (let pattern of patterns) {
      const match = normalizedText.match(pattern);
      if (match) {
        const type = match[1].charAt(0).toUpperCase() + match[1].slice(1).toLowerCase();
        const threshold = parseFloat(match[2]);
        const odds = parseFloat(match[3]);

        if (isValidOdds(odds) && !isNaN(threshold) && threshold > 0) {
          return { type, threshold, odds };
        }
      }
    }

    return null;
  }

  const clickableElements = document.querySelectorAll('button, [role="button"], a, div, span');

  clickableElements.forEach(element => {
    try {
      if (!isVisibleElement(element)) return;

      const elementText = extractText(element);
      if (!elementText || elementText.length > 150) return;

      const parsed = parseBetText(elementText);

      if (parsed) {
        const playerName = findPlayerName(element);

        if (playerName) {
          const betKey = `${playerName}-${parsed.type}-${parsed.threshold}-${parsed.odds}`;

          const isDuplicate = allBets.some(bet =>
            bet.key === betKey
          );

          if (!isDuplicate) {
            allBets.push({
              key: betKey,
              player: playerName,
              type: parsed.type,
              threshold: parsed.threshold,
              odds: parsed.odds
            });
          }
        }
      }
    } catch (e) {
      console.error('Error processing element:', e);
    }
  });

  const playerGroups = {};

  allBets.forEach(bet => {
    if (!playerGroups[bet.player]) {
      playerGroups[bet.player] = [];
    }

    playerGroups[bet.player].push({
      type: bet.type,
      threshold: bet.threshold,
      odds: bet.odds
    });
  });

  Object.keys(playerGroups).sort().forEach(playerName => {
    const bets = playerGroups[playerName].sort((a, b) => {
      if (a.type !== b.type) {
        return a.type === 'Over' ? -1 : 1;
      }
      return a.threshold - b.threshold;
    });

    players.push({
      name: playerName,
      bets: bets
    });
  });

  return {
    extracted_at: new Date().toISOString(),
    url: window.location.href,
    total_players: players.length,
    total_bets: allBets.length,
    players: players
  };
}

function copyToClipboard() {
  const copyBtn = document.getElementById('copyBtn');
  const status = document.getElementById('status');

  if (!extractedData) {
    showStatus('No data to copy', 'error');
    return;
  }

  const formattedText = formatBettingData(extractedData);

  navigator.clipboard.writeText(formattedText).then(() => {
    const originalText = copyBtn.textContent;
    copyBtn.textContent = 'Copied!';
    showStatus('Betting data copied to clipboard!', 'success');

    setTimeout(() => {
      copyBtn.textContent = originalText;
    }, 2000);
  }).catch(err => {
    showStatus('Failed to copy: ' + err.message, 'error');
  });
}

function showStatus(message, type) {
  const status = document.getElementById('status');
  status.textContent = message;
  status.className = `status ${type}`;
}
