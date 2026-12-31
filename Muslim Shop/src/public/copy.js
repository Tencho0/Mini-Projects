for (const box of document.querySelectorAll('.share')) {
  const button = box.querySelector('button'), manual = box.querySelector('div'), input = box.querySelector('input'), said = box.querySelector('[role=status]');
  box.hidden = false;
  button.addEventListener('click', async () => {
    const url = location.origin + location.pathname; // без ?s=: споделеният линк не е от нашия канал
    try {
      await navigator.clipboard.writeText(url);
      button.textContent = said.textContent = 'Линкът е копиран';
    } catch {
      manual.hidden = false;
      input.value = url;
      input.focus();
      input.select();
    }
  });
}

for (const button of document.querySelectorAll('[data-copy]')) {
  const what = document.getElementById(button.dataset.copy), label = button.querySelector('span'), said = document.getElementById('said');
  button.hidden = false;
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(button.dataset.value ?? what.textContent);
      said.className = 'skip';
      label.textContent = said.textContent = 'Копирано';
      setTimeout(() => { label.textContent = 'Копирай'; said.textContent = ''; }, 2500);
    } catch {
      getSelection().selectAllChildren(what);
      button.parentElement.append(said); // под самата стойност: съобщението не бива да закрива маркираното
      said.className = 'say';
      said.textContent = 'Не можахме да копираме. Текстът е маркиран: задръжте върху него и изберете „Копиране“.';
    }
  });
}
