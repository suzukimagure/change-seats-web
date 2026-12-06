// main.js — Web版
// 生成ロジックは Electron 版 (electron/scripts/main.js) の移植。
// 配置アルゴリズムは generateSeats に切り出し、検証を少しだけ追加している。

function shuffleArray(array) {
    const result = array.slice();
    for (let i = result.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
}

// settings: { vertical, horizontal, deleteLeft, deleteRight, eyesightList, girlSeatIndexes }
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
    const otherStudents = students.filter(s => !['female', 'male'].includes(s.gender));
    void boyEyeStudents; void boyNormalStudents; void otherStudents;

    const usedNumbers = new Set();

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

// 初期化は DOMContentLoaded で行う（window load だと Credits の外部 iframe 等が
// 読み込みを終えるまで Apply ボタンが有効にならないため）
function initApp() {
    showSection('Readme');

    document.getElementById('applyBtn').addEventListener('click', () => {
        const vertical = parseInt(document.getElementById('vertical').value);
        localStorage.setItem("vertical", vertical);
        const horizontal = parseInt(document.getElementById('horizontal').value);
        localStorage.setItem("horizontal", horizontal);
        const deleteRight = parseInt(document.getElementById('deleteRight').value) || 0;
        localStorage.setItem("deleteRight", deleteRight);
        const deleteLeft = parseInt(document.getElementById('deleteLeft').value) || 0;
        localStorage.setItem("deleteLeft", deleteLeft);
        const eyesightText = document.getElementById('eyesight').value.trim();
        localStorage.setItem("eyesightText", eyesightText);
        const eyesightList = eyesightText ? eyesightText.split(',').map(x => x.trim()) : [];
        const girlSeatsText = document.getElementById('girlsSeats').value.trim();
        localStorage.setItem("girlSeatsText", girlSeatsText);
        const girlSeatIndexes = girlSeatsText ? girlSeatsText.split(',').map(x => parseInt(x.trim())) : [];
        const studentCount = parseInt(document.getElementById('studentCount').value) || 0;
        localStorage.setItem("studentCount", studentCount);
        const girlNumbersText = document.getElementById('girlNumbers').value.trim();
        localStorage.setItem("girlNumbersText", girlNumbersText);
        const girlNumberSet = new Set(
            girlNumbersText ? girlNumbersText.split(',').map(x => parseInt(x.trim())).filter(x => !Number.isNaN(x)) : []
        );

        const settings = { vertical, horizontal, deleteLeft, deleteRight, eyesightList, girlSeatIndexes };

        const runWithStudents = (students) => {
            try {
                const seats2D = generateSeats(students, settings);

                displaySeats(seats2D);
                showSection('Main');
                setTimeout(() => animateSeats(), 100);

            } catch (err) {
                alert(err.message);
                console.error(err);
            }
        };

        const fileInput = document.getElementById('userJson');
        const file = fileInput.files[0];

        if (!vertical || !horizontal) {
            alert("縦横の席数を指定してください。");
            return;
        }

        if (!file && !studentCount) {
            alert("JSONファイルか人数のどちらかを指定してください。");
            return;
        }

        if (!file) {
            // JSONがない場合は出席番号だけの名簿を自動生成する
            const students = [];
            for (let n = 1; n <= studentCount; n++) {
                students.push({
                    name: "",
                    number: n,
                    gender: girlNumberSet.has(n) ? 'female' : 'male'
                });
            }
            runWithStudents(students);
            return;
        }

        const reader = new FileReader();
        reader.onload = function (e) {
            let students;
            try {
                students = JSON.parse(e.target.result);
            } catch (err) {
                alert("JSONの読み込みに失敗しました。形式が正しいか確認してください。");
                console.error(err);
                return;
            }

            runWithStudents(students);
        };

        reader.readAsText(file);
    });
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initApp);
} else {
    initApp();
}

function displaySeats(seats) {
    currentSeats2D = seats;
    let output = '<table border="1" style="border-collapse: collapse;">';
    for (let row of seats) {
        output += "<tr>";
        for (let seat of row) {
            if (!seat || seat.name === "空席") {
                output += `<td class="seat empty"></td>`;
            } else {
                let bgColor = "#ffffff";
                if (seat.gender === "male") bgColor = "#d0e6ff";
                else if (seat.gender === "female") bgColor = "#ffe0f0";
                const label = seat.name ? `${seat.name} (${seat.number})` : `${seat.number}`;
                output += `<td class="seat" style="background: ${bgColor};">${label}</td>`;
            }
        }
        output += "</tr>";
    }
    output += "</table>";

    let container = document.getElementById("seatDisplay");
    if (!container) {
        container = document.createElement("div");
        container.id = "seatDisplay";
        document.getElementById("sheets").appendChild(container);
    }
    container.innerHTML = output;
}

document.getElementById("shareBtn").addEventListener("click", () => {
    if (!currentSeats2D) {
        alert("席が生成されていません");
        return;
    }

    generateQR(currentSeats2D);
});
