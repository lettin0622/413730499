// --- 遊戲狀態變數 ---
let gameState = 'START'; 
let currentQuestionIndex = 0; 

// --- 時間與記錄變數 ---
let gameStartTime = 0;       
let questionStartTime = 0;   
let questionTimes = [];      

// --- 錯題與分數變數 ---
let incorrectlyShotWords = []; // 記錄每一次錯誤射擊
let currentQuestionMaxShots = 0;
let currentQuestionCorrectShots = 0; 
let errorTimer = 0; 

// --- 遊戲設定 ---
let player; 
let bullets = []; 
let questions = []; 
let currentQuestion; 
let macaronPink = '#FADDE1'; 
let airplaneImg; 
let gameTable; 
let backgroundProps = []; 

// --- SCORM 相關 ---
let SCORM_INITIALIZED = false;

// --- 固定畫布尺寸 ---
const CANVAS_W = 900; 
const CANVAS_H = 550;

function preload() {
    airplaneImg = loadImage('airplane.png');
    gameTable = loadTable('questions.csv', 'csv', 'header');
}

// --- SCORM 函式 ---
function scormInitialize() {
    if (typeof doLMSInitialize === 'function') {
        let result = doLMSInitialize();
        if (result === 'true' || result === true) {
            SCORM_INITIALIZED = true;
            document.getElementById('scorm-status').innerText = 'SCORM 狀態: 已連線';
            doLMSSetValue('cmi.completion_status', 'incomplete');
            doLMSCommit();
        }
    }
}

function scormTerminate() {
    if (!SCORM_INITIALIZED) return;
    let finalScore = max(0, 100 - (incorrectlyShotWords.length * 5));
    doLMSSetValue('cmi.score.raw', Math.round(finalScore));
    doLMSSetValue('cmi.score.max', 100);
    doLMSSetValue('cmi.score.min', 0);
    doLMSSetValue('cmi.completion_status', 'completed');
    doLMSSetValue('cmi.success_status', finalScore >= 60 ? 'passed' : 'failed');
    doLMSCommit();
    doLMSTerminate();
}

// --- 類別定義 ---
class Player {
    constructor() {
        this.w = 100; this.h = 65;
        this.x = CANVAS_W / 2 - this.w / 2;
        this.y = CANVAS_H - 100; 
        this.speed = 18; 
    }
    show() { image(airplaneImg, this.x, this.y, this.w, this.h); }
    move() {
        if (keyIsDown(LEFT_ARROW)) this.x = max(0, this.x - this.speed);
        if (keyIsDown(RIGHT_ARROW)) this.x = min(CANVAS_W - this.w, this.x + this.speed);
    }
}

class Bullet {
    constructor(x, y) {
        this.x = x; this.y = y; this.r = 12; 
        this.speed = 15; this.active = true;
    }
    show() { fill('#FF69B4'); noStroke(); ellipse(this.x, this.y, this.r * 2); }
    move() { this.y -= this.speed; if (this.y < 0) this.active = false; }
}

class Option {
    constructor(word, isTarget, x, y) {
        this.word = word; this.isTarget = isTarget; 
        this.x = x; this.y = y; this.w = 150; this.h = 60; 
        this.hit = false; this.falling = false; this.fallSpeed = 0; 
    }
    update() { if (this.falling) { this.y += this.fallSpeed; this.fallSpeed += 0.5; } }
    show() {
        if (this.falling && this.y > CANVAS_H) return; 
        fill(this.hit ? color(255, 100, 100) : '#9BEEF0');
        rect(this.x, this.y, this.w, this.h, 15); 
        fill(0); textAlign(CENTER, CENTER); textSize(24); 
        text(this.word, this.x + this.w / 2, this.y + this.h / 2);
    }
    hits(bullet) {
        let d = dist(bullet.x, bullet.y, this.x + this.w / 2, this.y + this.h / 2);
        return (d < 75 + bullet.r);
    }
}

// --- 初始化 ---
function setup() {
    const canvas = createCanvas(CANVAS_W, CANVAS_H); 
    canvas.parent('game-container'); 
    processCSVData();
    scormInitialize();
    player = new Player();
}

function draw() {
    background(macaronPink); 
    
    if (gameState === 'START') drawStartScreen();
    else if (gameState === 'INSTRUCTIONS') drawInstructionsScreen();
    else if (gameState === 'PLAYING') {
        player.move(); player.show();
        drawTotalTimer();
        drawStarProgress();

        for (let i = bullets.length - 1; i >= 0; i--) {
            bullets[i].move(); bullets[i].show();
            checkCollision(bullets[i], i);
            if (!bullets[i].active) bullets.splice(i, 1);
        }
        if (currentQuestion) {
            for (let option of currentQuestion.options) option.update(); 
        }
        drawQuestion();
        drawErrorOverlay(); 
    } 
    else if (gameState === 'FINISHED') drawFinishScreen();
    else if (gameState === 'REVIEWING') drawReviewScreen();
    
    if (errorTimer > 0) errorTimer--;
}

// --- 邏輯功能 ---
function processCSVData() {
    if (!gameTable) return;
    let rows = gameTable.getRows();
    questions = rows.map(row => {
        let targets = (row.getString('targets') || '').split('|');
        let distractors = (row.getString('distractors') || '').split('|');
        let options = [];
        targets.forEach(word => options.push({ word: word.trim(), isTarget: true }));
        distractors.forEach(word => options.push({ word: word.trim(), isTarget: false }));
        return { title: row.getString('title'), options, distractorCount: distractors.length };
    });
}

function loadNewQuestion() {
    if (currentQuestionIndex >= questions.length) { 
        gameState = 'FINISHED';
        scormTerminate();
        return;
    }
    questionStartTime = millis(); 
    let q = questions[currentQuestionIndex];
    currentQuestionMaxShots = q.distractorCount;
    currentQuestionCorrectShots = 0; 
    
    currentQuestion = { title: q.title, options: [] };
    let allOptions = shuffle([...q.options]);
    let startX = (CANVAS_W - (allOptions.length * 170)) / 2;
    for (let i = 0; i < allOptions.length; i++) {
        currentQuestion.options.push(new Option(allOptions[i].word, allOptions[i].isTarget, startX + i * 170, CANVAS_H / 3));
    }
}

function checkCollision(bullet, bulletIndex) {
    for (let option of currentQuestion.options) {
        if (option.hits(bullet) && !option.hit) { 
            option.hit = true; bullet.active = false; 
            if (!option.isTarget) {
                currentQuestionCorrectShots++;
                option.falling = true; option.fallSpeed = 2;
                if (currentQuestionCorrectShots === currentQuestionMaxShots) {
                    let timeTaken = (millis() - questionStartTime) / 1000;
                    questionTimes.push(timeTaken.toFixed(1));
                    currentQuestionIndex++; 
                    setTimeout(loadNewQuestion, 800); 
                }
            } else {
                // 射錯目標，記錄錯誤次數並扣分
                errorTimer = 30; 
                incorrectlyShotWords.push(option.word); 
                setTimeout(() => option.hit = false, 500); 
            }
            break; 
        }
    }
}

// --- 介面繪製 ---
function drawTotalTimer() {
    let elapsed = millis() - gameStartTime;
    let seconds = floor(elapsed / 1000) % 60;
    let minutes = floor(elapsed / 60000);
    fill(50); textSize(24); textAlign(LEFT, TOP);
    text(`⏱️ 總時間: ${nf(minutes, 2)}:${nf(seconds, 2)}`, 20, 20);
}

function drawStarProgress() {
    let startX = CANVAS_W - 160;
    for (let i = 0; i < 5; i++) {
        fill(i < currentQuestionIndex ? '#FFD700' : '#D3D3D3');
        drawStar(startX + i * 30, 35, 7, 15, 5);
    }
}

function drawStar(x, y, radius1, radius2, npoints) {
    let angle = TWO_PI / npoints;
    let halfAngle = angle / 2.0;
    beginShape();
    for (let a = 0; a < TWO_PI; a += angle) {
        let sx = x + cos(a) * radius2;
        let sy = y + sin(a) * radius2;
        vertex(sx, sy);
        sx = x + cos(a + halfAngle) * radius1;
        sy = y + sin(a + halfAngle) * radius1;
        vertex(sx, sy);
    }
    endShape(CLOSE);
}

function drawStartScreen() { 
    fill(255, 230); rect(0,0,CANVAS_W,CANVAS_H); 
    fill('#FF69B4'); textSize(50); textAlign(CENTER);
    text("英文顏色射擊測驗", CANVAS_W/2, CANVAS_H/2-50);
    fill(50); textSize(25); text("按 [ Enter ] 開始", CANVAS_W/2, CANVAS_H/2+50);
}

function drawInstructionsScreen() {
    fill(255, 230); rect(0,0,CANVAS_W,CANVAS_H); 
    fill('#FF69B4'); textSize(35); textAlign(CENTER);
    text("遊戲玩法", CANVAS_W/2, 100);
    fill(50); textSize(22);
    // 回歸原本的文字描述
    text("根據畫面上的題目，用子彈射擊『不符合』要求的單字。", CANVAS_W/2, 200);
    text("✈️ 左右鍵移動，🚀 空白鍵射擊", CANVAS_W/2, 260);
    text("按 [ Enter ] 進入遊戲", CANVAS_W/2, 400);
}

function drawQuestion() {
    fill(255, 230); rect(CANVAS_W/2 - 350, 65, 700, 80, 15);
    fill(50); textSize(28); textAlign(CENTER, CENTER);
    text(currentQuestion.title, CANVAS_W / 2, 105);
    for (let option of currentQuestion.options) option.show();
}

function drawFinishScreen() {
    fill(255, 245); rect(0, 0, CANVAS_W, CANVAS_H);
    fill('#FF69B4'); textSize(40); textAlign(CENTER);
    text("測驗完成！", CANVAS_W / 2, 70);
    
    // 計算分數：100 - (錯誤次數 * 5)
    let finalScore = max(0, 100 - (incorrectlyShotWords.length * 5));
    fill(0); textSize(32);
    text(`您的得分：${finalScore} 分`, CANVAS_W / 2, 130);
    textSize(18); fill(100);
    text(`(共射錯 ${incorrectlyShotWords.length} 次，每次扣 5 分)`, CANVAS_W / 2, 160);

    fill(50); textSize(18); textAlign(LEFT);
    let startY = 200;
    text("各題耗時記錄：", CANVAS_W/2 - 100, startY);
    for(let i=0; i<questionTimes.length; i++) {
        text(`第 ${i+1} 題: ${questionTimes[i]} 秒`, CANVAS_W/2 - 80, startY + 30 + i * 25);
    }

    // 按鈕：查看錯題
    fill('#A0D9B1'); rect(CANVAS_W/2 - 210, 420, 180, 50, 10);
    fill(0); textAlign(CENTER); textSize(20); text("查看錯題", CANVAS_W/2 - 120, 452);

    // 按鈕：再玩一次
    fill('#AED9E0'); rect(CANVAS_W/2 + 30, 420, 180, 50, 10);
    fill(0); text("再玩一次", CANVAS_W/2 + 120, 452);
}

function drawReviewScreen() {
    fill(255, 245); rect(0,0,CANVAS_W,CANVAS_H); textAlign(CENTER);
    fill('#FF69B4'); textSize(35); text("錯題清單", CANVAS_W/2, 80);
    
    let unique = [...new Set(incorrectlyShotWords)];
    if(unique.length === 0) {
        fill(50); text("太棒了！沒有任何錯誤。", CANVAS_W/2, CANVAS_H/2);
    } else {
        for(let i=0; i<unique.length; i++) {
            fill(255, 100, 100); rect(CANVAS_W/2-80, 140 + i*45, 160, 35, 5);
            fill(255); textSize(18); text(unique[i], CANVAS_W/2, 162 + i*45);
        }
    }
    
    // 按鈕：返回結算頁
    fill('#F9D5E5'); rect(CANVAS_W/2 - 90, CANVAS_H - 100, 180, 50, 10);
    fill(0); text("返回結算頁", CANVAS_W/2, CANVAS_H - 68);
}

function drawErrorOverlay() { if (errorTimer > 0) { fill(255, 0, 0, 100); rect(0, 0, CANVAS_W, CANVAS_H); fill(255); textSize(40); textAlign(CENTER); text("射錯了！這是題目要的單字！", CANVAS_W/2, CANVAS_H/2); } }

// --- 事件處理 ---
function keyPressed() {
    if (gameState === 'START' && keyCode === ENTER) { gameState = 'INSTRUCTIONS'; return false; }
    if (gameState === 'INSTRUCTIONS' && keyCode === ENTER) { 
        gameStartTime = millis(); 
        gameState = 'PLAYING'; loadNewQuestion(); return false; 
    }
    if (gameState === 'PLAYING' && (key === ' ' || keyCode === 32)) { bullets.push(new Bullet(player.x + player.w / 2, player.y)); return false; }
}

function mousePressed() {
    if (gameState === 'FINISHED') {
        // 點擊「查看錯題」
        if (mouseX > CANVAS_W/2 - 210 && mouseX < CANVAS_W/2 - 30 && mouseY > 420 && mouseY < 470) {
            gameState = 'REVIEWING';
        }
        // 點擊「再玩一次」
        if (mouseX > CANVAS_W/2 + 30 && mouseX < CANVAS_W/2 + 210 && mouseY > 420 && mouseY < 470) {
            resetGame();
        }
    } else if (gameState === 'REVIEWING') {
        // 點擊「返回結算頁」
        if (mouseX > CANVAS_W/2 - 90 && mouseX < CANVAS_W/2 + 90 && mouseY > CANVAS_H - 100 && mouseY < CANVAS_H - 50) {
            gameState = 'FINISHED';
        }
    }
}

function resetGame() { 
    currentQuestionIndex = 0; incorrectlyShotWords = []; bullets = []; questionTimes = []; 
    gameState = 'START'; 
}

function shuffle(array) {
    for (let i = array.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [array[i], array[j]] = [array[j], array[i]];
    }
    return array;
}