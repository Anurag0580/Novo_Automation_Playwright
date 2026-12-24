
pipeline {
    agent any

    stages {

        stage('Checkout') {
            steps {
                checkout scm
            }
        }

        stage('Clean Previous Test Reports') {
            steps {
                bat '''
@echo off
if exist playwright-report rmdir /s /q playwright-report
if exist allure-results rmdir /s /q allure-results
if exist allure-report rmdir /s /q allure-report
if exist test-results rmdir /s /q test-results
if exist blob-report rmdir /s /q blob-report
echo Previous test reports cleaned.
'''
            }
        }

        stage('Create .env') {
            steps {
                script {

                    def jobName = env.JOB_BASE_NAME

                    def isStg = jobName == 'Novo Qatar STG'

                    def isProduction = jobName in [
                        'Novo Qatar Prod New',
                        'Novo Qatar Prod'
                    ]

                    if (!isStg && !isProduction) {
                        error("Unsupported Jenkins job: ${jobName}")
                    }

                    def emailCredential = isStg
                        ? 'novo-stg-login-email'
                        : 'novo-qa-login-email'

                    def passwordCredential = isStg
                        ? 'novo-stg-login-password'
                        : 'novo-qa-login-password'

                    def mxCredential = isStg
                        ? 'novo-stg-mx-token'
                        : 'novo-qa-mx-token'

                    echo "Preparing environment for ${isStg ? 'STG' : 'PRODUCTION'}."

                    withCredentials([
                        string(
                            credentialsId: emailCredential,
                            variable: 'LOGIN_EMAIL'
                        ),
                        string(
                            credentialsId: passwordCredential,
                            variable: 'LOGIN_PASSWORD'
                        ),
                        string(
                            credentialsId: mxCredential,
                            variable: 'MX_TOKEN'
                        )
                    ]) {

                        writeFile file: 'create-env.cjs', text: '''
const fs = require("node:fs");

const required = [
    "PROD_FRONTEND_URL",
    "PROD_NEW_BACKEND_URL",
    "REAL_DOMAIN_URL",
    "MX_TOKEN",
    "LOGIN_EMAIL",
    "LOGIN_PASSWORD"
];

const missing = required.filter(
    key => !process.env[key] || !process.env[key].trim()
);

if (missing.length) {
    throw new Error(
        "Missing required Jenkins environment variables: " +
        missing.join(", ")
    );
}

const values = {
    FRONTEND_URL: process.env.PROD_FRONTEND_URL,
    PROD_FRONTEND_URL: process.env.PROD_FRONTEND_URL,
    PROD_NEW_BACKEND_URL: process.env.PROD_NEW_BACKEND_URL,
    PROD_LEGACY_BACKEND_URL: process.env.PROD_LEGACY_BACKEND_URL || "",
    PROD_BACKEND_URL: process.env.PROD_BACKEND_URL || "",
    REAL_DOMAIN_URL: process.env.REAL_DOMAIN_URL,
    mx_token: process.env.MX_TOKEN,
    LOGIN_EMAIL: process.env.LOGIN_EMAIL,
    LOGIN_PASSWORD: process.env.LOGIN_PASSWORD,
    LOGIN_PHONE: process.env.LOGIN_PHONE || ""
};

const content = Object.entries(values)
    .map(([key, value]) => `${key}=${JSON.stringify(value)}`)
    .join("\\n") + "\\n";

fs.writeFileSync(".env", content, {
    encoding: "utf8",
    mode: 0o600
});

console.log(".env created successfully. Secret values were not printed.");
'''

                        try {
                            bat 'node create-env.cjs'
                        } finally {
                            bat '''
@echo off
if exist create-env.cjs del /q create-env.cjs
'''
                        }
                    }
                }
            }
        }

        stage('Install Dependencies') {
            steps {
                bat 'npm ci'
            }
        }

        stage('Install Chromium') {
            steps {
                bat 'npx playwright install chromium'
            }
        }

        stage('Run Tests') {
            when {
                expression {
                    return params.RUN_TESTS == true
                }
            }
            steps {
                catchError(
                    buildResult: 'UNSTABLE',
                    stageResult: 'FAILURE'
                ) {
                    bat 'npx playwright test --project=chromium'
                }
            }
        }

        stage('Generate Allure Report') {
            when {
                expression {
                    return params.RUN_TESTS == true
                }
            }
            steps {
                bat '''
@echo off
if exist allure-results\\*.json (
    npx allure generate allure-results --clean -o allure-report
) else (
    echo No Allure results found. Skipping report generation.
)
'''
            }
        }
    }

    post {
        always {

            script {

                if (params.RUN_TESTS == true) {

                    archiveArtifacts(
                        artifacts: '''
playwright-report/**,
allure-report/**,
allure-results/**,
test-results/**,
blob-report/**
''',
                        allowEmptyArchive: true,
                        fingerprint: true
                    )

                    junit(
                        testResults: 'playwright-report/results.xml',
                        allowEmptyResults: true,
                        keepLongStdio: true
                    )

                    publishHTML(target: [
                        allowMissing: true,
                        alwaysLinkToLastBuild: true,
                        keepAll: true,
                        reportDir: 'allure-report',
                        reportFiles: 'index.html',
                        reportName: 'Allure Report'
                    ])

                } else {

                    echo 'RUN_TESTS is false. Report publishing skipped.'

                }

                if (params.RUN_TESTS != true) {

                    echo 'RUN_TESTS is not enabled. Test execution and summary skipped.'

                } else if (!fileExists('playwright-report/results.json')) {

                    echo 'No Playwright results found. Test summary skipped.'

                } else {

                    def results = readJSON file: 'playwright-report/results.json'

                    def passed = results?.stats?.expected ?: 0
                    def failed = results?.stats?.unexpected ?: 0
                    def skipped = results?.stats?.skipped ?: 0
                    def flaky = results?.stats?.flaky ?: 0

                    long durationMs = (results?.stats?.duration ?: 0) as long
                    long minutes = (long)(durationMs / 60000)
                    long seconds = (long)((durationMs % 60000) / 1000)

                    def frontend = env.PROD_FRONTEND_URL ?: ''
                    def lowerFrontend = frontend.toLowerCase()

                    def environmentName =
                        (lowerFrontend.contains('stg') ||
                         lowerFrontend.contains('uat') ||
                         lowerFrontend.contains('nuviotech.co'))
                        ? 'STG/UAT'
                        : 'PRODUCTION'

                    def branch = bat(
                        script: '@echo off\r\ngit rev-parse --abbrev-ref HEAD',
                        returnStdout: true
                    ).trim()

                    def failedTests = []
                    def flakyTests = []

                    def collectTests

                    collectTests = { node ->

                        if (node instanceof Map) {

                            if (node.containsKey('title') && node.containsKey('tests')) {

                                node.tests?.each { t ->

                                    boolean hasFailed = false
                                    boolean hasPassed = false

                                    t.results?.each { r ->

                                        if (r.status == 'failed') {
                                            hasFailed = true
                                        }

                                        if (r.status == 'passed') {
                                            hasPassed = true
                                        }
                                    }

                                    if (hasFailed && hasPassed) {
                                        flakyTests << node.title
                                    } else if (hasFailed) {
                                        failedTests << node.title
                                    }
                                }
                            }

                            node.values().each { value ->
                                collectTests(value)
                            }
                        }

                        if (node instanceof List) {
                            node.each {
                                collectTests(it)
                            }
                        }
                    }

                    collectTests(results)

                    echo """

========================================================

Novo Cinemas Regression Summary

Passed      : ${passed}
Failed      : ${failed}
Skipped     : ${skipped}
Flaky       : ${flaky}

Duration    : ${minutes} min ${seconds} sec

Environment : ${environmentName}
Country     : Qatar
Browser     : Chromium
Branch      : ${branch}
Build       : #${env.BUILD_NUMBER}

Allure Report:
${env.BUILD_URL}Allure_20Report/

========================================================

"""

                    if (!failedTests.isEmpty()) {

                        echo 'FAILED TEST CASES:'

                        failedTests.unique().each {
                            echo "- ${it}"
                        }
                    }

                    if (!flakyTests.isEmpty()) {

                        echo 'FLAKY TEST CASES:'

                        flakyTests.unique().each {
                            echo "- ${it}"
                        }
                    }
                }
            }
        }
    }
}
