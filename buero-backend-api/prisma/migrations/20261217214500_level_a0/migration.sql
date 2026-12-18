-- A0: курс «з нуля». Перед A1, щоб порядок значень у типі збігався зі сходами рівнів.
ALTER TYPE "Level" ADD VALUE IF NOT EXISTS 'A0' BEFORE 'A1';
