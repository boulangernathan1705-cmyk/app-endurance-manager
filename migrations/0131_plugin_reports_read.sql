-- « À vérifier » (espace gestionnaire) : un retour de testeur déjà lu ne revient plus dans la liste. Il reste gardé 60 jours.
ALTER TABLE plugin_reports ADD COLUMN read_at INTEGER;
