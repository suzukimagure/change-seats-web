// generator.js — change-seats-web
// 席替えの生成ロジックと Web UI。
// 生成ロジックは Electron 版 (electron/scripts/main.js) の移植、
// 共有リンクの形式は electron/scripts/shareQR.js、
// CSV 出力は electron/scripts/export.js に合わせている。

// ---------- 純粋ロジック（テスト可能） ----------

function shuffleArray(array) {
    const result = array.slice();
    for (let i = result.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
}

// settings: { vertical, horizontal, deleteLeft, deleteRight, eyesightList, girlSeatIndexes }
// 戻り値: seats2D（生徒オブジェクトまたは null の2次元配列）
// 条件が不正な場合は Error を投げる（メッセージはそのまま表示する）。
function generateSeats(students, settings) {
    const vertical = settings.vertical;
    const horizontal = settings.horizontal;
    const deleteLeft = settings.deleteLeft || 0;
    const deleteRight = settings.deleteRight || 0;
    const eyesightList = settings.eyesightList || [];
    const girlSeatIndexes = settings.girlSeatIndexes || [];

    const totalSeats = vertical * horizontal;
    const adjustedSeats = totalSeats - deleteLeft - deleteRight;

    if (students.length > adjustedSeats) {
        throw new Error("席数（削除分を除く）が生徒数より少ないです。");
    }

    if (girlSeatIndexes.length > 0) {
        const girlCount = students.filter(s => s.gender === 'female').length;
        if (girlSeatIndexes.length > girlCount) {
            throw new Error("女子専用席が女子の人数を超えています。");
        }
        if (girlSeatIndexes.some(idx => !Number.isInteger(idx) || idx < 0 || idx >= totalSeats)) {
            throw new Error("女子席リストに範囲外の席番号が含まれています。");
        }
    }

    const seats2D = Array.from({ length: vertical }, () =>
        Array.from({ length: horizontal }, () => null)
    );

    const eyesightSet = new Set(eyesightList.map(String));
    const girlStudents = students.filter(s => s.gender === 'female');
    const boyStudents = students.filter(s => s.gender === 'male');

    const girlEyeStudents = girlStudents.filter(s => eyesightSet.has(String(s.number)));
    const girlNormalStudents = girlStudents.filter(s => !eyesightSet.has(String(s.number)));
    const boyEyeStudents = boyStudents.filter(s => eyesightSet.has(String(s.number)));
    const boyNormalStudents = boyStudents.filter(s => !eyesightSet.has(String(s.number)));
    // 元の実装では otherStudents は分類のみで配置順には影響しない
    const otherStudents = students.filter(s => !['female', 'male'].includes(s.gender));
    void boyEyeStudents; void boyNormalStudents; void otherStudents;

    const usedNumbers = new Set();

    // 1. 女子専用席に女子を配置
    const girlSeatPositions = girlSeatIndexes.map(index => ({
        row: Math.floor(index / horizontal),
        col: index % horizontal
    }));

    const shuffledGirls = shuffleArray([...girlEyeStudents, ...girlNormalStudents]);
    girlSeatPositions.forEach(pos => {
        const student = shuffledGirls.shift();
        if (student) {
            seats2D[pos.row][pos.col] = student;
            usedNumbers.add(student.number);
        }
    });

    // 2. 前の席希望の生徒を2行目（index 1）に配置
    const targetRow = 1;
    if (vertical > targetRow) {
        const validCols = [];
        for (let j = 0; j < horizontal; j++) {
            if (targetRow === vertical - 1 && (j < deleteLeft || j >= horizontal - deleteRight)) continue;
            if (girlSeatPositions.some(pos => pos.row === targetRow && pos.col === j)) continue;
            if (!seats2D[targetRow][j]) validCols.push(j);
        }
        const shuffledCols = shuffleArray(validCols);
        const remainingEyeStudents = shuffleArray(
            students.filter(s => eyesightSet.has(String(s.number)) && !usedNumbers.has(s.number))
        );
        shuffledCols.forEach(col => {
            if (remainingEyeStudents.length === 0) return;
            const student = remainingEyeStudents.shift();
            seats2D[targetRow][col] = student;
            usedNumbers.add(student.number);
        });
    }

    // 3. 残りの生徒をランダムに配置（最終行の削除席は飛ばす）
    const remainingStudents = shuffleArray(
        students.filter(s => !usedNumbers.has(s.number))
    );

    for (let i = 0; i < vertical; i++) {
        for (let j = 0; j < horizontal; j++) {
            if (i === vertical - 1 && (j < deleteLeft || j >= horizontal - deleteRight)) continue;
            if (!seats2D[i][j] && remainingStudents.length > 0) {
                const student = remainingStudents.shift();
                seats2D[i][j] = student;
                usedNumbers.add(student.number);
            }
        }
    }

    return seats2D;
}

// 共有リンク用シリアライズ（viewer.js の deserializeSeats と互換）
function serializeSeats(seats2D) {
    const flat = seats2D.flat().map(seat => {
        if (!seat) return "__";
        return `${String(seat.number).padStart(2, '0')}${seat.gender[0]}`;
    });

    const payload = {
        v: 1,
        r: seats2D.length,
        c: seats2D[0].length,
        d: flat
    };

    return btoa(JSON.stringify(payload))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
}

// CSV 文字列の生成（export.js と同じ形式: 各席 = 出席番号,名前 の2列）
function buildCSVContent(seats2D) {
    let csvContent = "";

    for (let i = 0; i < seats2D.length; i++) {
        const row = seats2D[i].flatMap(seat => {
            if (seat && seat.name !== "空席") {
                return [`${seat.number}`, `"${String(seat.name).replaceAll('"', '""')}"`];
            }
            return ["空席", ""];
        }).join(",");

        csvContent += row + "\n";
    }

    return csvContent;
}

// ---------- Web UI ----------

if (typeof document !== 'undefined') {
    let currentStudents = null;
    let currentSeats2D = null;

    const SAMPLE_STUDENTS = [
        { "name": "田中", "number": 1, "gender": "male" },
        { "name": "鈴木", "number": 2, "gender": "female" },
        { "name": "佐藤", "number": 3, "gender": "male" },
        { "name": "高橋", "number": 4, "gender": "female" },
        { "name": "伊藤", "number": 5, "gender": "male" },
        { "name": "渡辺", "number": 6, "gender": "female" },
        { "name": "山本", "number": 7, "gender": "male" },
        { "name": "中村", "number": 8, "gender": "female" },
        { "name": "小林", "number": 9, "gender": "male" },
        { "name": "加藤", "number": 10, "gender": "female" },
        { "name": "吉田", "number": 11, "gender": "male" },
        { "name": "山田", "number": 12, "gender": "female" }
    ];

    // 表示モード切替: ハッシュ付きURLはビューア、無ければ生成UI
    const hasHashData = location.hash.length > 1;
    document.getElementById('viewerSection').hidden = !hasHashData;
    document.getElementById('generatorSection').hidden = hasHashData;

    if (!hasHashData) {
        initGenerator();
    }

    function readSettingsFromForm() {
        const eyesightText = document.getElementById('eyesight').value.trim();
        const girlSeatsText = document.getElementById('girlsSeats').value.trim();
        return {
            vertical: parseInt(document.getElementById('vertical').value),
            horizontal: parseInt(document.getElementById('horizontal').value),
            deleteRight: parseInt(document.getElementById('deleteRight').value) || 0,
            deleteLeft: parseInt(document.getElementById('deleteLeft').value) || 0,
            eyesightList: eyesightText ? eyesightText.split(',').map(x => x.trim()).filter(x => x !== '') : [],
            girlSeatIndexes: girlSeatsText ? girlSeatsText.split(',').map(x => parseInt(x.trim())).filter(x => !Number.isNaN(x)) : [],
            eyesightText,
            girlSeatsText
        };
    }

    function saveSettings(s) {
        localStorage.setItem("vertical", s.vertical);
        localStorage.setItem("horizontal", s.horizontal);
        localStorage.setItem("deleteRight", s.deleteRight);
        localStorage.setItem("deleteLeft", s.deleteLeft);
        localStorage.setItem("eyesightText", s.eyesightText);
        localStorage.setItem("girlSeatsText", s.girlSeatsText);
    }

    function restoreSettings() {
        const map = {
            vertical: "vertical", horizontal: "horizontal",
            deleteRight: "deleteRight", deleteLeft: "deleteLeft",
            eyesight: "eyesightText", girlsSeats: "girlSeatsText"
        };
        for (const [id, key] of Object.entries(map)) {
            const v = localStorage.getItem(key);
            if (v !== null) document.getElementById(id).value = v;
        }
    }

    function renderSeats(seats2D) {
        let output = '<table border="1" style="border-collapse: collapse; margin: auto;">';
        for (let row of seats2D) {
            output += "<tr>";
            for (let seat of row) {
                if (!seat || seat.name === "空席") {
                    output += `<td class="seat empty" style="min-width:64px;height:48px;"></td>`;
                } else {
                    let bgColor = "#ffffff";
                    if (seat.gender === "male") bgColor = "#d0e6ff";
                    else if (seat.gender === "female") bgColor = "#ffe0f0";
                    output += `<td class="seat" style="background: ${bgColor}; min-width:64px;height:48px; text-align:center;">${seat.name} (${seat.number})</td>`;
                }
            }
            output += "</tr>";
        }
        output += "</table>";
        document.getElementById('genSeatDisplay').innerHTML = output;
    }

    function runGenerate() {
        const s = readSettingsFromForm();
        if (!s.vertical || !s.horizontal) {
            alert("縦横の席数を指定してください。");
            return;
        }
        if (!currentStudents) {
            alert("JSONファイルを選択してください。");
            return;
        }
        saveSettings(s);
        try {
            currentSeats2D = generateSeats(currentStudents, s);
        } catch (err) {
            alert(err.message);
            return;
        }
        renderSeats(currentSeats2D);
        document.getElementById('resultActions').hidden = false;
        const url = location.origin + location.pathname + '#' + serializeSeats(currentSeats2D);
        document.getElementById('shareUrl').value = url;
    }

    function initGenerator() {
        restoreSettings();

        document.getElementById('userJson').addEventListener('change', (ev) => {
            const file = ev.target.files[0];
            if (!file) return;
            const reader = new FileReader();
            reader.onload = function (e) {
                try {
                    const parsed = JSON.parse(e.target.result);
                    if (!Array.isArray(parsed)) throw new Error("not an array");
                    currentStudents = parsed;
                    document.getElementById('studentCount').textContent = `名簿: ${parsed.length}人`;
                } catch (err) {
                    alert("JSONの読み込みに失敗しました。形式が正しいか確認してください。");
                    console.error(err);
                }
            };
            reader.readAsText(file);
        });

        document.getElementById('sampleBtn').addEventListener('click', () => {
            currentStudents = SAMPLE_STUDENTS;
            document.getElementById('studentCount').textContent = `名簿: サンプル ${SAMPLE_STUDENTS.length}人`;
        });

        document.getElementById('applyBtn').addEventListener('click', runGenerate);
        document.getElementById('reshuffleBtn').addEventListener('click', runGenerate);

        document.getElementById('copyShareBtn').addEventListener('click', async () => {
            const input = document.getElementById('shareUrl');
            try {
                await navigator.clipboard.writeText(input.value);
                alert("共有リンクをコピーしました。");
            } catch (e) {
                input.select();
                document.execCommand('copy');
            }
        });

        document.getElementById('exportBtn').addEventListener('click', () => {
            if (!currentSeats2D) {
                alert("席が生成されていません");
                return;
            }
            const BOM = new Uint8Array([0xEF, 0xBB, 0xBF]);
            const utf8Encoded = new TextEncoder().encode(buildCSVContent(currentSeats2D));
            const blob = new Blob([BOM, utf8Encoded], { type: "text/csv;charset=utf-8;" });
            const link = document.createElement("a");
            const url = URL.createObjectURL(blob);
            link.href = url;
            link.download = "seats_utf8_bom.csv";
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
        });

        document.getElementById('storageClear').addEventListener('click', () => {
            localStorage.clear();
            alert("保存した設定をクリアしました。");
        });
    }
}
