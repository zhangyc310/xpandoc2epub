import java.io.*;
import com.adobe.epubcheck.api.EpubCheck;
import com.adobe.epubcheck.reporting.CheckingReport;

// One isolated report per complete publication. Reuse only the JVM and validator classes.
class Batch {
  public static void main(String[] args) throws Exception {
    int failed = 0;
    for (String name : args) {
      try (PrintWriter out = new PrintWriter(name + ".json", "UTF-8")) {
        CheckingReport report = new CheckingReport(out, name);
        report.initialize();
        int result = new EpubCheck(new File(name), report).doValidate();
        report.generate();
        System.out.println(name + " " + result);
        if (result != 0) failed++;
      }
    }
    if (failed != 0) System.exit(1);
  }
}
